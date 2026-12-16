// web-push 발송기(PRD 9장 웹 푸시 행). 알림 보관 시간(TTL)은 1시간: 그 안에 기기가 켜지지 않으면 버린다.
// 보내기 전에 구독 주소가 허용 목록(lib/notify/endpoint.ts)에 있는지 다시 본다. 아니면 보내지 않고 410처럼 다뤄
// 워커가 그 구독을 지운다(내부 주소·느린 주소로 요청을 보내지 않는다, 보안 검토 S4-5).
import { sendNotification } from "web-push";
import { isAllowedPushEndpoint } from "@/lib/notify/endpoint";
import type { VapidConfig } from "@/lib/notify/vapid";
import type { PushSender } from "./notify";

export const PUSH_TTL_SECONDS = 3600;

export function webPushSender(config: VapidConfig): PushSender {
  return async (subscription, payload) => {
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      throw Object.assign(new Error("push endpoint not allowed"), { statusCode: 410 });
    }
    return sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      payload,
      {
        TTL: PUSH_TTL_SECONDS,
        urgency: "high",
        timeout: 10_000,
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
      },
    );
  };
}
