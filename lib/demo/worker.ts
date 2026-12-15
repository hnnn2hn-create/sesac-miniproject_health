// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 워커 실행. 실제 환경에서는 jobs insert 트리거가 pg_net으로
// /api/internal/jobs를 부르지만(9장), 시연 저장소에는 DB 트리거가 없어 "보내기" 응답 뒤 같은 서버에서 바로 돌린다.
import "server-only";
import { getDemoStoreAccess } from "@/lib/data";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runWorker } from "@/lib/worker/run";

export async function runDemoWorker() {
  return runWorker(createDemoWorkerBackend(getDemoStoreAccess()), { extractor: createFakeExtractor() });
}
