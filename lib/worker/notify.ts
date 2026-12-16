// notify 작업(PRD F-15-R7, M-09): 매분 대상 dose를 골라 웹 푸시를 보낸다.
// 순서: 후보(권한·설정·구독이 있는 것만, 저장소가 거른다) → M-09 시각 판정(lib/notify/rules.ts)
//   → 발송 기록 선점(unique(dose_id, kind, recipient)라 1번만) → 수신자의 구독마다 발송(실패 1회 재시도)
//   → 410·404 응답 구독은 바로 삭제(Q-06) → 결과 기록(sent·failed·gone, 지연 ms). 약 이름·본문은 기록하지 않는다(NFR-07).
// 한 수신자의 구독들은 한꺼번에 보내고(Promise.allSettled), 한 번 돌 때 전체 마감(deadlineMs)을 둔다.
//   느린 주소 하나가 다른 사람의 알림을 막지 않게 한다(보안 검토 S4-5). 마감이 지나면 새 후보는 선점하지 않고
//   다음 분 작업으로 넘기며, 마감까지 끝나지 않은 발송은 failed로 친다.
import { buildPayload, dueAt, TEMPLATE_FOR, type NotificationKind, type NotifyCandidate, type TemplateId } from "@/lib/notify/rules";

export type StoredPushSubscription = { endpoint: string; p256dh: string; auth: string };

export type DeliveryStatus = "sent" | "failed" | "gone";

export interface NotifyBackend {
  /** now 기준 후보: active 약의 지난 36시간 dose × 켜진 설정 × 지금 can_view인 수신자 × 구독 1개 이상, 이미 기록된 키 제외. */
  notifyCandidates(now: Date): Promise<NotifyCandidate[]>;
  /** 발송 기록을 먼저 만든다. 이미 있으면 null(중복 방지, F-15-R4). */
  claimDelivery(input: {
    dose_id: string;
    kind: NotificationKind;
    recipient_user_id: string;
    template_id: TemplateId;
    scheduled_for: Date;
  }): Promise<string | null>;
  finishDelivery(id: string, status: DeliveryStatus, sentAt: Date | null, latencyMs: number | null): Promise<void>;
  pushSubscriptions(userId: string): Promise<StoredPushSubscription[]>;
  deletePushSubscription(endpoint: string): Promise<void>;
}

/** 실패하면 statusCode를 가진 오류를 던진다(web-push WebPushError와 같다). */
export type PushSender = (subscription: StoredPushSubscription, payload: string) => Promise<{ statusCode: number }>;

export type NotifyResult = { sent: number; failed: number; gone: number; removedSubscriptions: number };

/** 실패 응답에서 상태 코드를 꺼낸다. */
export function statusOf(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const code = (error as { statusCode: unknown }).statusCode;
    if (typeof code === "number") return code;
  }
  return null;
}

const isGone = (code: number | null) => code === 404 || code === 410;

type SendOutcome = "sent" | "gone" | "failed";

/** 한 번 돌 때 전체 마감 기본값. pg_cron이 매분 넣으므로 1분 안에 끝낸다. */
export const NOTIFY_DEADLINE_MS = 45_000;

/** 마감 시각까지 끝나지 않으면 failed. */
function beforeDeadline(send: Promise<SendOutcome>, deadline: number): Promise<SendOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<SendOutcome>((resolve) => {
    timer = setTimeout(() => resolve("failed"), Math.max(0, deadline - Date.now()));
  });
  return Promise.race([send, late]).finally(() => clearTimeout(timer));
}

async function sendOnce(sender: PushSender, sub: StoredPushSubscription, payload: string): Promise<SendOutcome> {
  // 기타 실패는 1회 재시도(F-15-R7)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await sender(sub, payload);
      return "sent";
    } catch (e) {
      if (isGone(statusOf(e))) return "gone";
    }
  }
  return "failed";
}

export async function runNotify(
  backend: NotifyBackend,
  sender: PushSender,
  options: { now: () => Date; kinds?: readonly NotificationKind[]; deadlineMs?: number },
): Promise<NotifyResult> {
  const deadline = Date.now() + (options.deadlineMs ?? NOTIFY_DEADLINE_MS);
  const now = options.now();
  const result: NotifyResult = { sent: 0, failed: 0, gone: 0, removedSubscriptions: 0 };
  for (const c of await backend.notifyCandidates(now)) {
    // 마감이 지나면 남은 후보는 기록을 만들지 않고 둔다(다음 분에 다시 후보가 된다).
    if (Date.now() >= deadline) break;
    if (options.kinds && !options.kinds.includes(c.kind)) continue;
    const at = dueAt(c, now);
    if (!at) continue;
    const deliveryId = await backend.claimDelivery({
      dose_id: c.dose_id,
      kind: c.kind,
      recipient_user_id: c.recipient_user_id,
      template_id: TEMPLATE_FOR[c.kind],
      scheduled_for: at,
    });
    if (!deliveryId) continue;
    const payload = JSON.stringify(buildPayload(c));
    const subs = await backend.pushSubscriptions(c.recipient_user_id);
    const settled = await Promise.allSettled(subs.map((sub) => beforeDeadline(sendOnce(sender, sub, payload), deadline)));
    const outcomes: SendOutcome[] = settled.map((s) => (s.status === "fulfilled" ? s.value : "failed"));
    for (const [i, outcome] of outcomes.entries()) {
      if (outcome !== "gone") continue;
      await backend.deletePushSubscription(subs[i].endpoint);
      result.removedSubscriptions += 1;
    }
    const status: DeliveryStatus = outcomes.includes("sent") ? "sent" : outcomes.includes("failed") ? "failed" : "gone";
    const sentAt = status === "sent" ? options.now() : null;
    await backend.finishDelivery(deliveryId, status, sentAt, sentAt ? Math.max(0, sentAt.getTime() - at.getTime()) : null);
    result[status] += 1;
  }
  return result;
}
