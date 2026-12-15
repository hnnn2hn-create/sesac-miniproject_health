// 워커 엔드포인트(PRD 9장 "작업 큐", S-01). pg_net(jobs insert 트리거, 1분 cron)이 공유 비밀과 함께 부른다.
// 비밀 없는 호출은 401. 시연 모드에서는 시연 저장소를, 아니면 Supabase 워커 저장소(lib/worker/supabase-backend.ts)를 쓴다.
import { getDemoStoreAccess } from "@/lib/data";
import { isDemoMode } from "@/lib/demo/mode";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { workerExtractor } from "@/lib/worker/extractor";
import { handleWorkerRequest } from "@/lib/worker/http";
import { createSupabaseWorkerBackend } from "@/lib/worker/supabase-backend";

export const runtime = "nodejs";
// Vercel Hobby 함수 시간 제한 안. 워커는 45초가 지나면 새 작업을 집지 않는다(S-02).
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleWorkerRequest(request, {
    secret: process.env.WORKER_SECRET,
    backend: () => (isDemoMode() ? createDemoWorkerBackend(getDemoStoreAccess()) : createSupabaseWorkerBackend()),
    options: { extractor: workerExtractor() },
  });
}
