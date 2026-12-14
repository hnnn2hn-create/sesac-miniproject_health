// [MVP 전용 — 0b B-0에서 삭제] `npm run worker:purge`: 시연 저장소에서 미완료 업로드 정리(purge_stale_upload)를 손으로 실행한다.
// 실제 환경에서는 pg_cron이 매일 KST 00:05에 작업을 넣고 워커가 처리한다(9장). 시연에는 cron이 없어 이 명령으로 대신한다.
// 24시간 넘게 uploaded(보내다 만) 상태인 서류의 이미지를 먼저 지우고 서류 행을 지운다.
import { createFileObjectStore } from "@/lib/demo/object-store";
import { loadStoreFile, persistStoreFile } from "@/lib/demo/store-file";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runWorker } from "@/lib/worker/run";

const store = loadStoreFile();
const jobs = (store.jobs ??= []);
if (!jobs.some((j) => j.kind === "purge_stale_upload" && (j.status === "queued" || j.status === "running"))) {
  const now = new Date().toISOString();
  jobs.push({
    id: `job-purge-${Date.now()}`,
    kind: "purge_stale_upload",
    document_id: null,
    page_no: null,
    status: "queued",
    attempts: 0,
    run_after: now,
    locked_until: null,
    last_error_code: null,
    created_at: now,
  });
  persistStoreFile(store);
}

const before = loadStoreFile().documents.filter((d) => d.status === "uploaded").length;
const logs = await runWorker(
  createDemoWorkerBackend({ load: () => loadStoreFile(), save: (s) => persistStoreFile(s), objects: createFileObjectStore() }),
);
const after = loadStoreFile().documents.filter((d) => d.status === "uploaded").length;
console.log(`처리한 작업: ${logs.map((l) => `${l.kind}=${l.outcome}`).join(", ") || "없음"}`);
console.log(`보내다 만 서류: ${before}건 → ${after}건 (24시간이 안 지난 서류는 남깁니다)`);
