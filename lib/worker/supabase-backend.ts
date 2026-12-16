// 워커 저장소의 Supabase 구현. RLS 우회(service_role) 키를 쓰는 허용 경로(NFR-04: lib/worker/)다.
// 작업 상태 변경은 모두 DB 함수(supabase/migrations/20261215120000_s1_4_jobs_worker.sql)로 하고,
// 객체 읽기·삭제는 Storage API로 한다(SQL로 storage.objects를 지우지 않는다).
// 실제 프로젝트 연결 확인(S-01)은 클라우드 연결 증분에서 한다.
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NotifyCandidate } from "@/lib/notify/rules";
import type { BeginResult } from "./extract";
import type { FailureCode } from "./mask-check";
import type { ClaimedJob, MaskCheckContext, WorkerBackend, WorkerKind } from "./run";

const BUCKET = "documents";
/** ban_user 차단 기간(Auth ban_duration 형식). */
export const BAN_DURATION = "876000h";

function adminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("워커 서버 설정이 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 오류 메시지에 값이 섞일 수 있어 코드만 남긴다(NFR-07). */
function fail(step: string): never {
  throw new Error(`worker_db_${step}`);
}

export function createSupabaseWorkerBackend(client: SupabaseClient = adminClient()): WorkerBackend {
  return {
    async claimJobs(limit, kinds: readonly WorkerKind[]): Promise<ClaimedJob[]> {
      const { data, error } = await client.rpc("claim_jobs", { p_limit: limit, p_kinds: kinds });
      if (error) fail("claim");
      return (data ?? []) as ClaimedJob[];
    },

    async maskCheckContext(documentId, pageNo): Promise<MaskCheckContext | null> {
      const { data: doc, error } = await client
        .from("documents")
        .select("profile_id, status")
        .eq("id", documentId)
        .maybeSingle();
      if (error) fail("document");
      if (!doc) return null;
      const { data: pages, error: pagesError } = await client
        .from("document_pages")
        .select("page_no, storage_path, mask_regions, template_id, no_identifier_confirmed, width_px, height_px")
        .eq("document_id", documentId);
      if (pagesError) fail("pages");
      const list = pages ?? [];
      return {
        profile_id: doc.profile_id,
        document_status: doc.status,
        page_count: list.length,
        page: list.find((p) => p.page_no === pageNo) ?? null,
      };
    },

    async readObject(path) {
      const { data, error } = await client.storage.from(BUCKET).download(path);
      if (error) {
        // 없는 객체는 null(파일 검사 실패), 그 밖의 오류는 던져서 재시도한다.
        const status = (error as { status?: number; statusCode?: string | number }).status ??
          Number((error as { statusCode?: string | number }).statusCode);
        if (status === 400 || status === 404) return null;
        fail("download");
      }
      return new Uint8Array(await data.arrayBuffer());
    },

    async removeObjects(paths) {
      if (paths.length === 0) return;
      const { error } = await client.storage.from(BUCKET).remove(paths);
      if (error) fail("remove");
    },

    async passMaskCheck(jobId) {
      const { error } = await client.rpc("mask_check_pass", { p_job_id: jobId });
      if (error) fail("pass");
    },

    async rejectMaskCheck(jobId, code: FailureCode) {
      const { error } = await client.rpc("mask_check_reject", { p_job_id: jobId, p_code: code });
      if (error) fail("reject");
    },

    async completeJob(jobId) {
      const { error } = await client.rpc("complete_job", { p_job_id: jobId });
      if (error) fail("complete");
    },

    async failJob(jobId, errorCode, final = false) {
      const { data, error } = await client.rpc("fail_job", { p_job_id: jobId, p_error_code: errorCode, p_final: final });
      if (error) fail("fail");
      return (data as string | null) ?? null;
    },

    // ── 추출(S2-1). 상태 변경은 모두 DB 함수(20261216120000_s2_1_extraction.sql) ──

    async beginExtraction(jobId, meta): Promise<BeginResult> {
      const { data, error } = await client.rpc("begin_extraction", {
        p_job_id: jobId,
        p_provider: meta.provider,
        p_model_id: meta.model_id,
        p_prompt_version: meta.prompt_version,
        p_schema_version: meta.schema_version,
      });
      if (error) fail("begin_extraction");
      const row = (data ?? [])[0] as { outcome: string; extraction_id: string | null; document_type: string | null } | undefined;
      if (!row) fail("begin_extraction");
      if (row.outcome === "ok" && row.extraction_id) {
        return { outcome: "ok", extraction_id: row.extraction_id, document_type: row.document_type };
      }
      return { outcome: row.outcome === "manual" ? "manual" : "skip", extraction_id: null, document_type: row.document_type };
    },

    async precheckExtraction(extractionId) {
      const { data, error } = await client.rpc("precheck_extraction", { p_extraction_id: extractionId });
      if (error) fail("precheck");
      const row = (data ?? [])[0] as { ok: boolean; reason: string | null } | undefined;
      return row ?? { ok: false, reason: "not_found" };
    },

    async extractionPages(extractionId) {
      const { data, error } = await client.rpc("extraction_pages", { p_extraction_id: extractionId });
      if (error) fail("extraction_pages");
      return (data ?? []) as { page_no: number; storage_path: string }[];
    },

    async blockExtraction(extractionId, jobId, reason) {
      const { error } = await client.rpc("block_extraction", { p_extraction_id: extractionId, p_job_id: jobId, p_reason: reason });
      if (error) fail("block_extraction");
    },

    async finishExtraction(input) {
      const { data, error } = await client.rpc("finish_extraction", {
        p_extraction_id: input.extractionId,
        p_job_id: input.jobId,
        p_document_type: input.documentType,
        p_issued_at: input.issuedAt,
        p_institution: input.institution,
        p_raw_json: input.raw,
        p_validation_report: input.report,
        p_fields: input.rows,
        p_latency_ms: input.latencyMs,
        p_input_tokens: input.usage.input_tokens,
        p_output_tokens: input.usage.output_tokens,
        p_cost_usd: input.costUsd,
      });
      if (error) fail("finish_extraction");
      return (data as string | null) ?? null;
    },

    async rejectExtractionIdentifier(input) {
      const { error } = await client.rpc("reject_extraction_identifier", {
        p_extraction_id: input.extractionId,
        p_job_id: input.jobId,
        p_latency_ms: input.latencyMs,
        p_input_tokens: input.usage.input_tokens,
        p_output_tokens: input.usage.output_tokens,
        p_cost_usd: input.costUsd,
      });
      if (error) fail("reject_identifier");
      // 운영자 경보(R-06): 외부 알림 서비스 없이 서버 로그에 코드만 남긴다(값·번호 없음). DB에는 ops_alerts 1건.
      console.warn("[ops_alert] identifier_detected");
    },

    async staleUploads() {
      const { data, error } = await client.rpc("stale_uploads");
      if (error) fail("stale");
      return (data ?? []) as { document_id: string; profile_id: string }[];
    },

    async deleteStaleUpload(documentId) {
      const { data, error } = await client.rpc("delete_stale_upload", { p_document_id: documentId });
      if (error) fail("delete");
      return data === true;
    },

    // ── 계정 로그인 차단(S5-2, F-11-R3 ③). Auth Admin API는 service_role 키로만 부를 수 있다(워커 모듈 안). ──
    async banUser(userId) {
      // 약 100년. 물리 삭제(0b B-1)에서 auth.users 행을 지울 때까지 유지한다.
      const { error } = await client.auth.admin.updateUserById(userId, { ban_duration: BAN_DURATION });
      if (error) fail("ban_user");
    },

    // ── 알림(S4-5). 후보·발송 기록은 DB 함수(20261224120000_s4_5_push.sql), 구독은 표를 직접(service_role) ──

    async notifyCandidates(at) {
      const { data, error } = await client.rpc("notify_candidates", { p_now: at.toISOString() });
      if (error) fail("notify_candidates");
      return ((data ?? []) as (NotifyCandidate & { quiet_start: string; quiet_end: string })[]).map((c) => ({
        ...c,
        // Postgres time은 HH:MM:SS로 온다
        quiet_start: c.quiet_start.slice(0, 5),
        quiet_end: c.quiet_end.slice(0, 5),
      }));
    },

    async claimDelivery(input) {
      const { data, error } = await client.rpc("claim_notification_delivery", {
        p_dose_id: input.dose_id,
        p_kind: input.kind,
        p_recipient_user_id: input.recipient_user_id,
        p_template_id: input.template_id,
        p_scheduled_for: input.scheduled_for.toISOString(),
      });
      if (error) fail("claim_delivery");
      return (data as string | null) ?? null;
    },

    async finishDelivery(id, status, sentAt, latencyMs) {
      const { error } = await client.rpc("finish_notification_delivery", {
        p_id: id,
        p_status: status,
        p_sent_at: sentAt?.toISOString() ?? null,
        p_latency_ms: latencyMs,
      });
      if (error) fail("finish_delivery");
    },

    async pushSubscriptions(userId) {
      const { data, error } = await client.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", userId);
      if (error) fail("subscriptions");
      return data ?? [];
    },

    async deletePushSubscription(endpoint) {
      const { error } = await client.from("push_subscriptions").delete().eq("endpoint", endpoint);
      if (error) fail("delete_subscription");
    },
  };
}
