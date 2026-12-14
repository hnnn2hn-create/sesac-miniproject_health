// [MVP 전용 — 0b B-0에서 삭제] 시연 저장소(.data/demo-store.json + 내 컴퓨터 폴더)용 워커 저장소.
// supabase/migrations/20261215120000_s1_4_jobs_worker.sql의 워커 함수와 같은 규칙으로 동작한다.
// 각 메서드는 읽기·바꾸기·저장을 await 없이 한 번에 해서, 같은 서버 안에서 워커가 동시에 돌아도 한 작업은 한 번만 집힌다.
import type { ObjectStore } from "@/lib/data/repository";
import type { DemoJob, DemoStore } from "@/lib/data/types";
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

    async failJob(jobId, errorCode) {
      const store = access.load();
      const job = (store.jobs ?? []).find((j) => j.id === jobId && j.status === "running");
      if (!job) return null;
      job.locked_until = null;
      job.last_error_code = errorCode;
      if ((job.attempts ?? 1) < MAX_ATTEMPTS) {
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
      access.save(store);
      return profileId;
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
  };
}
