// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 워커 실행. 실제 환경에서는 jobs insert 트리거가 pg_net으로
// /api/internal/jobs를 부르지만(9장), 시연 저장소에는 DB 트리거가 없어 "보내기" 응답 뒤 같은 서버에서 바로 돌린다.
import "server-only";
import { getDemoStoreAccess } from "@/lib/data";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import type { NotificationKind } from "@/lib/notify/rules";
import type { VapidConfig } from "@/lib/notify/vapid";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runNotify } from "@/lib/worker/notify";
import { webPushSender } from "@/lib/worker/push-sender";
import { runWorker } from "@/lib/worker/run";

export async function runDemoWorker() {
  return runWorker(createDemoWorkerBackend(getDemoStoreAccess()), { extractor: createFakeExtractor() });
}

/**
 * 알림 판정 1회(S4-5). 시연 모드에는 매분 도는 pg_cron이 없어 알림 설정 화면의 버튼으로 돌린다.
 * at은 판정 시각(미복용 시험은 2시간 뒤로 가정), kinds로 종류를 좁힌다.
 */
export async function runDemoNotify(vapid: VapidConfig, at: Date, kinds?: readonly NotificationKind[]) {
  return runNotify(createDemoWorkerBackend(getDemoStoreAccess()), webPushSender(vapid), { now: () => at, kinds });
}
