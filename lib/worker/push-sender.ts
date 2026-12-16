// web-push 발송기(PRD 9장 웹 푸시 행). 알림 보관 시간(TTL)은 1시간: 그 안에 기기가 켜지지 않으면 버린다.
import { sendNotification } from "web-push";
import type { VapidConfig } from "@/lib/notify/vapid";
import type { PushSender } from "./notify";

export const PUSH_TTL_SECONDS = 3600;

export function webPushSender(config: VapidConfig): PushSender {
  return (subscription, payload) =>
    sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      payload,
      {
        TTL: PUSH_TTL_SECONDS,
        urgency: "high",
        timeout: 10_000,
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
      },
    );
}
