// [MVP 전용 — 0b B-0에서 삭제] 시연 저장소(.data/demo-store.json + 내 컴퓨터 폴더)용 워커 저장소.
// supabase/migrations/20261215120000_s1_4_jobs_worker.sql의 워커 함수와 같은 규칙으로 동작한다.
// 각 메서드는 읽기·바꾸기·저장을 await 없이 한 번에 해서, 같은 서버 안에서 워커가 동시에 돌아도 한 작업은 한 번만 집힌다.
import { randomUUID } from "node:crypto";
import type { ObjectStore } from "@/lib/data/repository";
import { CANDIDATE_LOOKBACK_MS, type NotifyCandidate } from "@/lib/notify/rules";
import { isConsentWithdrawn } from "@/lib/data/memory";
import type { DemoExtraction, DemoJob, DemoStore } from "@/lib/data/types";
import type { BeginResult } from "./extract";
import type { ClaimedJob, MaskCheckContext, WorkerBackend, WorkerKind } from "./run";
import { MAX_ATTEMPTS } from "./run";

export type DemoStoreAccess = {
  load(): DemoStore;
  save(store: DemoStore): void;
  objects: ObjectStore;
  now?: () => Date;
};

const LOCK_MS = 5 * 60_000;
const RETRY_DELAY_MS = 30_000;
const STALE_MS = 24 * 60 * 60_000;

export function createDemoWorkerBackend(access: DemoStoreAccess): WorkerBackend {
  const now = access.now ?? (() => new Date());
  const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NEGATIVE_INFINITY);

  const runningJob = (store: DemoStore, jobId: string, kind?: DemoJob["kind"]): DemoJob => {
    const job = (store.jobs ?? []).find((j) => j.id === jobId);
    if (!job || job.status !== "running" || (kind && job.kind !== kind)) {
      throw new Error("처리 중인 작업이 아닙니다.");
    }
    return job;
  };

  const skipQueuedPages = (store: DemoStore, documentId: string | null) => {
    for (const j of store.jobs ?? []) {
      if (j.document_id === documentId && j.kind === "mask_check" && j.status === "queued") {
        j.status = "done";
        j.last_error_code = "document_failed";
      }
    }
  };

  return {
    async claimJobs(limit, kinds: readonly WorkerKind[]): Promise<ClaimedJob[]> {
      const store = access.load();
      const t = now().getTime();
      const picked = (store.jobs ?? [])
        .filter(
          (j) =>
            (kinds as readonly string[]).includes(j.kind) &&
            ((j.status === "queued" && ms(j.run_after) <= t) || (j.status === "running" && ms(j.locked_until) < t)),
        )
        .sort((a, b) => ms(a.run_after) - ms(b.run_after) || a.created_at.localeCompare(b.created_at))
        .slice(0, Math.max(limit, 0));
      for (const j of picked) {
        j.status = "running";
        j.locked_until = new Date(t + LOCK_MS).toISOString();
        j.attempts = (j.attempts ?? 0) + 1;
      }
      if (picked.length > 0) access.save(store);
      return picked.map((j) => ({
        id: j.id,
        kind: j.kind as WorkerKind,
        document_id: j.document_id,
        page_no: j.page_no,
        attempts: j.attempts ?? 1,
        user_id: j.user_id ?? null,
      }));
    },

    async maskCheckContext(documentId, pageNo): Promise<MaskCheckContext | null> {
      const store = access.load();
      const doc = store.documents.find((d) => d.id === documentId);
      if (!doc) return null;
      const pages = (store.document_pages ?? []).filter((p) => p.document_id === documentId);
      const page = pages.find((p) => p.page_no === pageNo);
      return {
        profile_id: doc.profile_id,
        document_status: doc.status,
        page_count: pages.length,
        page: page
          ? {
              page_no: page.page_no,
              storage_path: page.storage_path,
              mask_regions: page.mask_regions,
              template_id: page.template_id,
              no_identifier_confirmed: page.no_identifier_confirmed,
              width_px: page.width_px,
              height_px: page.height_px,
            }
          : null,
      };
    },

    async readObject(path) {
      return access.objects.get(path);
    },

    async removeObjects(paths) {
      for (const path of paths) await access.objects.remove(path);
    },

    async passMaskCheck(jobId) {
      const store = access.load();
      const job = runningJob(store, jobId, "mask_check");
      job.status = "done";
      job.locked_until = null;
      job.last_error_code = null;
      const doc = store.documents.find((d) => d.id === job.document_id);
      if (doc && doc.status === "verifying") {
        const pages = (store.document_pages ?? []).filter((p) => p.document_id === doc.id);
        const page = pages.find((p) => p.page_no === job.page_no);
        if (page && page.masked_at === null) page.masked_at = now().toISOString();
        if (pages.every((p) => p.masked_at !== null)) {
          doc.identifier_masked = true;
          doc.status = "extracting";
          const jobs = (store.jobs ??= []);
          if (!jobs.some((j) => j.document_id === doc.id && j.kind === "extract")) {
            jobs.push({
              id: `job-${doc.id}-extract`,
              kind: "extract",
              document_id: doc.id,
              page_no: null,
              status: "queued",
              attempts: 0,
              run_after: now().toISOString(),
              locked_until: null,
              last_error_code: null,
              created_at: now().toISOString(),
            });
          }
        }
      }
      access.save(store);
    },

    async rejectMaskCheck(jobId, code) {
      const store = access.load();
      const job = runningJob(store, jobId, "mask_check");
      const doc = store.documents.find((d) => d.id === job.document_id);
      if (doc && doc.status === "verifying") {
        doc.status = "failed";
        doc.failure_code = code;
        doc.identifier_masked = false;
      }
      job.status = "failed";
      job.locked_until = null;
      job.last_error_code = code;
      skipQueuedPages(store, job.document_id);
      access.save(store);
    },

    async completeJob(jobId) {
      const store = access.load();
      const job = (store.jobs ?? []).find((j) => j.id === jobId && j.status === "running");
      if (!job) return;
      job.status = "done";
      job.locked_until = null;
      job.last_error_code = null;
      access.save(store);
    },

    async failJob(jobId, errorCode, final = false) {
      const store = access.load();
      const job = (store.jobs ?? []).find((j) => j.id === jobId && j.status === "running");
      if (!job) return null;
      job.locked_until = null;
      job.last_error_code = errorCode;
      if ((job.attempts ?? 1) < MAX_ATTEMPTS && !final) {
        job.status = "queued";
        job.run_after = new Date(now().getTime() + RETRY_DELAY_MS).toISOString();
        access.save(store);
        return null;
      }
      job.status = "failed";
      let profileId: string | null = null;
      const doc = job.kind === "mask_check" ? store.documents.find((d) => d.id === job.document_id) : undefined;
      if (doc && doc.status === "verifying") {
        doc.status = "failed";
        doc.failure_code = "mask_check_failed";
        doc.identifier_masked = false;
        profileId = doc.profile_id;
        skipQueuedPages(store, doc.id);
      }
      if (job.kind === "extract") {
        const ext = (store.extractions ?? []).find((e) => e.job_id === job.id && e.status === "pending");
        if (ext) {
          ext.status = "failed";
          ext.error_code = errorCode;
        }
        const exDoc = store.documents.find((d) => d.id === job.document_id);
        if (exDoc && exDoc.status === "extracting") {
          exDoc.status = "failed";
          exDoc.failure_code = "extract_failed";
        }
      }
      access.save(store);
      return profileId;
    },

    // ── 추출(S2-1): supabase/migrations/20261216120000_s2_1_extraction.sql과 같은 규칙.
    // 시연 저장소에는 동의 행이 없어 시드 사용자는 동의한 것으로 본다(동의 검사 자체는 DB 테스트가 본다).

    async beginExtraction(jobId, meta): Promise<BeginResult> {
      const store = access.load();
      const job = runningJob(store, jobId, "extract");
      const doc = store.documents.find((d) => d.id === job.document_id);
      if (!doc || doc.status !== "extracting") {
        job.status = "done";
        job.locked_until = null;
        job.last_error_code = "document_not_extracting";
        access.save(store);
        return { outcome: "skip", extraction_id: null, document_type: doc?.document_type ?? null };
      }
      const pages = (store.document_pages ?? []).filter((p) => p.document_id === doc.id);
      if (!doc.identifier_masked || pages.some((p) => p.masked_at === null)) throw new Error("TR-4");
      const list = (store.extractions ??= []);
      let ext = list.find((e) => e.job_id === jobId);
      if (!ext) {
        ext = {
          id: `ext-${jobId}`,
          document_id: doc.id,
          job_id: jobId,
          status: "pending",
          ...meta,
          raw_json: null,
          validation_report: null,
          error_code: null,
          latency_ms: null,
          input_tokens: null,
          output_tokens: null,
          cost_usd: null,
          created_at: now().toISOString(),
        } satisfies DemoExtraction;
        list.push(ext);
        access.save(store);
      }
      return { outcome: "ok", extraction_id: ext.id, document_type: doc.document_type };
    },

    async precheckExtraction(extractionId) {
      const store = access.load();
      const ext = (store.extractions ?? []).find((e) => e.id === extractionId);
      const doc = ext && store.documents.find((d) => d.id === ext.document_id);
      if (!ext || !doc) return { ok: false, reason: "not_found" };
      // DB precheck_extraction과 같은 순서: 삭제 요청 → 가림 → 동의(F-11-R4, AC-F11-1)
      const profile = store.profiles.find((p) => p.id === doc.profile_id);
      if (profile?.deletion_requested_at) return { ok: false, reason: "deletion_requested" };
      const pages = (store.document_pages ?? []).filter((p) => p.document_id === doc.id);
      if (!doc.identifier_masked || pages.some((p) => p.masked_at === null || p.hidden_at !== null)) {
        return { ok: false, reason: "not_masked" };
      }
      if (isConsentWithdrawn(store, doc.profile_id, "sensitive")) return { ok: false, reason: "no_sensitive_consent" };
      if (ext.provider !== "manual" && isConsentWithdrawn(store, doc.profile_id, "overseas_transfer")) {
        return { ok: false, reason: "no_overseas_consent" };
      }
      return { ok: true, reason: null };
    },

    async extractionPages(extractionId) {
      const store = access.load();
      const ext = (store.extractions ?? []).find((e) => e.id === extractionId);
      return (store.document_pages ?? [])
        .filter((p) => ext && p.document_id === ext.document_id && p.masked_at !== null && p.hidden_at === null)
        .sort((a, b) => a.page_no - b.page_no)
        .map((p) => ({ page_no: p.page_no, storage_path: p.storage_path }));
    },

    async blockExtraction(extractionId, jobId, reason) {
      const store = access.load();
      const ext = (store.extractions ?? []).find((e) => e.id === extractionId && e.status === "pending");
      if (ext) {
        ext.status = "failed";
        ext.error_code = `precheck_${reason}`;
        const doc = store.documents.find((d) => d.id === ext.document_id);
        if (doc && doc.status === "extracting" && (reason === "no_overseas_consent" || reason === "no_sensitive_consent")) {
          doc.status = "manual";
        }
      }
      const job = (store.jobs ?? []).find((j) => j.id === jobId && j.status === "running");
      if (job) {
        job.status = "done";
        job.locked_until = null;
        job.last_error_code = `precheck_${reason}`;
      }
      access.save(store);
    },

    async finishExtraction(input) {
      const store = access.load();
      const ext = (store.extractions ?? []).find((e) => e.id === input.extractionId && e.status === "pending");
      if (!ext || ext.job_id !== input.jobId) throw new Error("대기 중인 추출 행이 아닙니다.");
      const doc = store.documents.find((d) => d.id === ext.document_id);
      const dup = doc
        ? store.documents.find(
            (d) =>
              d.id !== doc.id &&
              d.profile_id === doc.profile_id &&
              d.status === "confirmed" &&
              d.document_type === input.documentType &&
              d.issued_at === input.issuedAt &&
              d.institution_name === input.institution,
          )
        : undefined;
      const fields = (store.extraction_fields ??= []);
      input.rows.forEach((r, i) => fields.push({ id: `${ext.id}-f${i}`, extraction_id: ext.id, confirmed_value_json: null, ...r }));
      Object.assign(ext, {
        status: "done",
        error_code: null,
        raw_json: input.raw,
        validation_report: { ...input.report, duplicate_document_id: dup?.id ?? null },
        latency_ms: input.latencyMs,
        input_tokens: input.usage.input_tokens,
        output_tokens: input.usage.output_tokens,
        cost_usd: input.costUsd,
      });
      if (doc && doc.status === "extracting") {
        doc.status = "needs_review";
        doc.document_type = input.documentType;
        doc.document_type_source = "model";
        doc.issued_at = input.issuedAt;
        doc.institution_name = input.institution;
      }
      const job = (store.jobs ?? []).find((j) => j.id === input.jobId && j.status === "running");
      if (job) {
        job.status = "done";
        job.locked_until = null;
        job.last_error_code = null;
      }
      access.save(store);
      return dup?.id ?? null;
    },

    async rejectExtractionIdentifier(input) {
      const store = access.load();
      const ext = (store.extractions ?? []).find((e) => e.id === input.extractionId && e.status === "pending");
      if (!ext || ext.job_id !== input.jobId) throw new Error("대기 중인 추출 행이 아닙니다.");
      Object.assign(ext, {
        status: "failed",
        error_code: "identifier_detected",
        raw_json: null,
        validation_report: null,
        latency_ms: input.latencyMs,
        input_tokens: input.usage.input_tokens,
        output_tokens: input.usage.output_tokens,
        cost_usd: input.costUsd,
      });
      const doc = store.documents.find((d) => d.id === ext.document_id);
      if (doc) {
        doc.status = "failed";
        doc.failure_code = "identifier_detected";
      }
      const t = now().toISOString();
      for (const p of store.document_pages ?? []) {
        if (p.document_id === ext.document_id && p.hidden_at === null) p.hidden_at = t;
      }
      (store.ops_alerts ??= []).push({ id: `alert-${ext.id}`, kind: "identifier_detected", document_id: ext.document_id, created_at: t });
      const job = (store.jobs ?? []).find((j) => j.id === input.jobId && j.status === "running");
      if (job) {
        job.status = "done";
        job.locked_until = null;
        job.last_error_code = "identifier_detected";
      }
      access.save(store);
    },


    async staleUploads() {
      const store = access.load();
      const limit = now().getTime() - STALE_MS;
      return store.documents
        .filter((d) => d.status === "uploaded" && d.created_at !== undefined && ms(d.created_at) < limit)
        .map((d) => ({ document_id: d.id, profile_id: d.profile_id }));
    },

    async deleteStaleUpload(documentId) {
      const store = access.load();
      const limit = now().getTime() - STALE_MS;
      const doc = store.documents.find((d) => d.id === documentId);
      if (!doc || doc.status !== "uploaded" || doc.created_at === undefined || ms(doc.created_at) >= limit) return false;
      store.documents = store.documents.filter((d) => d.id !== documentId);
      store.document_pages = (store.document_pages ?? []).filter((p) => p.document_id !== documentId);
      store.jobs = (store.jobs ?? []).filter((j) => j.document_id !== documentId);
      access.save(store);
      return true;
    },

    // 시연에는 Auth가 없어 사용자에 차단 시각만 적는다(화면은 이 사용자로 쓸 수 없게 막는다, F-11-R3 ③).
    async banUser(userId) {
      const store = access.load();
      const user = store.users.find((u) => u.id === userId);
      if (!user) throw new Error("사용자가 없습니다.");
      user.banned_at ??= now().toISOString();
      access.save(store);
    },

    // ── 알림(S4-5). DB notify_candidates·claim/finish_notification_delivery(20261224120000_s4_5_push.sql)와 같은 규칙 ──

    async notifyCandidates(at) {
      const store = access.load();
      const t = at.getTime();
      const subscribed = new Set((store.push_subscriptions ?? []).map((s) => s.user_id));
      const delivered = new Set((store.notification_deliveries ?? []).map((d) => `${d.dose_id}|${d.kind}|${d.recipient_ref}`));
      // F-15-R5: 지금 can_view인 수신자만(본인 계정이거나 철회되지 않은 can_view 권한 행). 삭제 요청 프로필은 뺀다(user_can_view).
      const canView = (profileId: string, userId: string) =>
        store.profiles.some((p) => p.id === profileId && !p.deletion_requested_at) &&
        (store.profiles.some((p) => p.id === profileId && p.account_user_id === userId) ||
          store.profile_access.some((a) => a.profile_id === profileId && a.user_id === userId && a.can_view && !a.revoked_at));
      const out: NotifyCandidate[] = [];
      for (const dose of store.medication_doses) {
        const st = Date.parse(dose.scheduled_at);
        if (st > t || st <= t - CANDIDATE_LOOKBACK_MS) continue;
        const med = store.medications.find((m) => m.id === dose.medication_id);
        if (!med || med.status !== "active") continue;
        const profile = store.profiles.find((p) => p.id === med.profile_id);
        if (!profile) continue;
        const hasActiveLog = store.medication_logs.some((l) => l.dose_id === dose.id && l.canceled_at === null);
        for (const pref of store.notification_prefs ?? []) {
          if (pref.profile_id !== profile.id || !pref.enabled) continue;
          if (!subscribed.has(pref.recipient_user_id) || !canView(profile.id, pref.recipient_user_id)) continue;
          if (delivered.has(`${dose.id}|${pref.kind}|${pref.recipient_user_id}`)) continue;
          out.push({
            dose_id: dose.id,
            profile_id: profile.id,
            profile_name: profile.display_name,
            scheduled_at: dose.scheduled_at,
            has_active_log: hasActiveLog,
            kind: pref.kind,
            recipient_user_id: pref.recipient_user_id,
            quiet_start: pref.quiet_start,
            quiet_end: pref.quiet_end,
          });
        }
      }
      return out;
    },

    async claimDelivery(input) {
      const store = access.load();
      const deliveries = (store.notification_deliveries ??= []);
      if (deliveries.some((d) => d.dose_id === input.dose_id && d.kind === input.kind && d.recipient_ref === input.recipient_user_id)) {
        return null;
      }
      const id = randomUUID();
      deliveries.push({
        id,
        dose_id: input.dose_id,
        kind: input.kind,
        recipient_ref: input.recipient_user_id,
        channel: "web_push",
        template_id: input.template_id,
        status: "pending",
        scheduled_for: input.scheduled_for.toISOString(),
        sent_at: null,
        latency_ms: null,
      });
      access.save(store);
      return id;
    },

    async finishDelivery(id, status, sentAt, latencyMs) {
      const store = access.load();
      const d = (store.notification_deliveries ?? []).find((x) => x.id === id);
      if (!d) return;
      Object.assign(d, { status, sent_at: sentAt?.toISOString() ?? null, latency_ms: latencyMs });
      access.save(store);
    },

    async pushSubscriptions(userId) {
      return (access.load().push_subscriptions ?? [])
        .filter((s) => s.user_id === userId)
        .map((s) => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
    },

    async deletePushSubscription(endpoint) {
      const store = access.load();
      store.push_subscriptions = (store.push_subscriptions ?? []).filter((s) => s.endpoint !== endpoint);
      access.save(store);
    },
  };
}
