// 워커 1회 실행(PRD 9장 "작업 큐", 8.2 jobs). 시간 예산 안에서 작업을 1건씩 집어 처리한다(S-02: 실행당 처리량).
// 저장소는 WorkerBackend 하나로 감싼다: 실제는 supabase-backend.ts(service_role), 시연은 demo-backend.ts.
// 기록은 작업 id·종류·결과 코드·시간만 남긴다(값·본문 없음, NFR-07).
import { documentObjectPath, MAX_PAGES } from "@/lib/upload/limits";
import type { Extractor } from "@/lib/extraction/provider";
import { type ExtractionBackend, ExtractJobError, type ExtractOutcome, runExtract } from "./extract";
import { checkPage, type FailureCode, type PageForCheck, type RejectReason } from "./mask-check";
import { type NotifyBackend, type PushSender, runNotify } from "./notify";

/** 워커가 처리하는 작업(S1-4 가림 확인·정리, S2-1 서류 단위 추출, S4-5 알림 발송, S5-2 계정 로그인 차단). */
export const WORKER_KINDS = ["mask_check", "extract", "purge_stale_upload", "notify", "ban_user"] as const;
export type WorkerKind = (typeof WORKER_KINDS)[number];

/** 작업당 시도 횟수 상한(E3: 1회 재시도). */
export const MAX_ATTEMPTS = 2;

export type ClaimedJob = {
  id: string;
  kind: WorkerKind;
  document_id: string | null;
  page_no: number | null;
  attempts: number;
  /** ban_user 작업의 대상 사용자(F-11-R3 ③). 다른 작업은 null. */
  user_id?: string | null;
};

export type MaskCheckContext = {
  profile_id: string;
  document_status: string;
  page_count: number;
  page: (PageForCheck & { storage_path: string }) | null;
};

export interface WorkerBackend extends ExtractionBackend, NotifyBackend {
  /** claim_jobs: for update skip locked + locked_until 5분 선점, attempts + 1. */
  claimJobs(limit: number, kinds: readonly WorkerKind[]): Promise<ClaimedJob[]>;
  /** 가림 확인할 페이지와 서류 상태. 서류가 없으면 null. */
  maskCheckContext(documentId: string, pageNo: number): Promise<MaskCheckContext | null>;
  readObject(path: string): Promise<Uint8Array | null>;
  /** 없는 경로는 무시한다. */
  removeObjects(paths: string[]): Promise<void>;
  passMaskCheck(jobId: string): Promise<void>;
  rejectMaskCheck(jobId: string, code: FailureCode): Promise<void>;
  completeJob(jobId: string): Promise<void>;
  /**
   * 재시도면 null, 끝내 실패해 가림 확인 서류를 failed로 두었으면 그 서류의 profile_id(객체 삭제용).
   * final이면 시도 횟수와 상관없이 바로 실패로 끝낸다. 추출 작업의 최종 실패는 서류를 extract_failed로 둔다(객체는 남김).
   */
  failJob(jobId: string, errorCode: string, final?: boolean): Promise<string | null>;
  staleUploads(): Promise<{ document_id: string; profile_id: string }[]>;
  deleteStaleUpload(documentId: string): Promise<boolean>;
  /** 계정 로그인 차단(F-11-R3 ③). 실제는 Auth Admin API(service_role), 시연은 저장소의 사용자 표시. */
  banUser(userId: string): Promise<void>;
}

export type JobOutcome =
  | "passed"
  | `rejected:${RejectReason}`
  | "skipped"
  | "purged"
  | "notified"
  | "banned"
  | ExtractOutcome
  | "retry"
  | "failed";

export type JobLog = { jobId: string; kind: WorkerKind; outcome: JobOutcome; ms: number };

export type RunOptions = {
  /** 이 시간이 지나면 새 작업을 집지 않는다(호스팅 함수 시간 제한 안). */
  budgetMs?: number;
  /** 이번 실행에서 처리할 작업 수 상한. */
  maxJobs?: number;
  now?: () => number;
  /**
   * 추출 작업은 실행 시작 뒤 이 시간 안에만 새로 집는다. LLM 호출(최대 45초)이 호스팅 함수 제한(60초) 안에 끝나게 한다.
   * 늦게 남은 추출 작업은 다음 실행(즉시 호출 또는 1분 안전망)이 집는다.
   */
  extractClaimWindowMs?: number;
  /**
   * 추출 모듈(M-01). 실제 모드는 Ollama(OLLAMA_MODEL) 다음 Anthropic, 시연은 가짜, 둘 다 없으면 unconfiguredExtractor(/api/internal/jobs는 늘 넘긴다).
   * 넘기지 않은 실행은 추출 작업을 집지 않는다(대기로 남겨 다음 실행이 처리).
   */
  extractor?: Extractor;
  /** 웹 푸시 발송기(F-15). VAPID 키가 없으면 넘기지 않는다: 그때 notify 작업은 발송 기록 없이 끝난다(skipped). */
  pushSender?: PushSender;
  /** notify 판정 시각(테스트의 가짜 시계). 기본은 지금. */
  clock?: () => Date;
};

/** 서류의 페이지 객체 경로 전부(행이 없는 고아 객체까지 지우려고 1~10쪽 모두). */
export function allPagePaths(profileId: string, documentId: string): string[] {
  return Array.from({ length: MAX_PAGES }, (_, i) => documentObjectPath(profileId, documentId, i + 1));
}

class JobError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function runMaskCheck(backend: WorkerBackend, job: ClaimedJob): Promise<JobOutcome> {
  if (!job.document_id || !job.page_no) throw new JobError("bad_job");
  const ctx = await backend.maskCheckContext(job.document_id, job.page_no);
  // 서류가 이미 실패했거나 정리되었으면 할 일이 없다(다른 페이지가 먼저 거부됨).
  if (!ctx || ctx.document_status !== "verifying" || !ctx.page) {
    await backend.completeJob(job.id);
    return "skipped";
  }
  const bytes = await backend.readObject(ctx.page.storage_path);
  const result = bytes
    ? await checkPage(bytes, ctx.page, ctx.page_count)
    : ({ ok: false, code: "file_check_failed", reason: "decode_failed" } as const);
  if (result.ok) {
    await backend.passMaskCheck(job.id);
    return "passed";
  }
  // 객체를 먼저 지우고 상태를 바꾼다. 중간에 끊겨도 다시 돌면 객체가 없어 같은 거부로 끝난다.
  await backend.removeObjects(allPagePaths(ctx.profile_id, job.document_id));
  await backend.rejectMaskCheck(job.id, result.code);
  return `rejected:${result.reason}`;
}

async function runPurge(backend: WorkerBackend, job: ClaimedJob): Promise<JobOutcome> {
  for (const stale of await backend.staleUploads()) {
    await backend.removeObjects(allPagePaths(stale.profile_id, stale.document_id));
    await backend.deleteStaleUpload(stale.document_id);
  }
  await backend.completeJob(job.id);
  return "purged";
}

async function processJob(backend: WorkerBackend, job: ClaimedJob, options: RunOptions): Promise<JobOutcome> {
  try {
    // 죽은 작업을 다시 집어 상한을 넘었으면 처리하지 않고 실패로 끝낸다.
    if (job.attempts > MAX_ATTEMPTS) throw new JobError("attempts_exceeded");
    if (job.kind === "mask_check") return await runMaskCheck(backend, job);
    if (job.kind === "extract") {
      if (!options.extractor) throw new JobError("no_extractor");
      return await runExtract(backend, options.extractor, job.id);
    }
    if (job.kind === "notify") {
      if (options.pushSender) {
        await runNotify(backend, options.pushSender, { now: options.clock ?? (() => new Date()) });
      }
      await backend.completeJob(job.id);
      return options.pushSender ? "notified" : "skipped";
    }
    if (job.kind === "ban_user") {
      if (!job.user_id) throw new JobError("bad_job");
      await backend.banUser(job.user_id);
      await backend.completeJob(job.id);
      return "banned";
    }
    return await runPurge(backend, job);
  } catch (e) {
    const code = e instanceof JobError || e instanceof ExtractJobError ? e.code : "worker_error";
    const final = e instanceof ExtractJobError && e.final;
    const failedProfile = await backend.failJob(job.id, code, final);
    if (failedProfile !== null) {
      // 가림 확인 최종 실패: 남은 객체를 지운다.
      if (job.document_id) await backend.removeObjects(allPagePaths(failedProfile, job.document_id));
      return "failed";
    }
    if (job.kind === "mask_check") return "retry";
    return final || job.attempts >= MAX_ATTEMPTS ? "failed" : "retry";
  }
}

export async function runWorker(backend: WorkerBackend, options: RunOptions = {}): Promise<JobLog[]> {
  const now = options.now ?? (() => performance.now());
  const budgetMs = options.budgetMs ?? 45_000;
  const maxJobs = options.maxJobs ?? 100;
  const withoutExtract = WORKER_KINDS.filter((k) => k !== "extract");
  const extractWindowMs = options.extractClaimWindowMs ?? 10_000;
  const start = now();
  const logs: JobLog[] = [];
  while (logs.length < maxJobs && now() - start < budgetMs) {
    const kinds = options.extractor && now() - start < extractWindowMs ? WORKER_KINDS : withoutExtract;
    const [job] = await backend.claimJobs(1, kinds);
    if (!job) break;
    const t0 = now();
    const outcome = await processJob(backend, job, options);
    logs.push({ jobId: job.id, kind: job.kind, outcome, ms: Math.round(now() - t0) });
  }
  return logs;
}
