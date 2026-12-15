// [MVP 전용 — S-07 스파이크, 버리는 시험 코드. S4-5 본 구현 때 삭제] 웹 푸시 발송·수신 시험(PRD 9.2 S-07, Q-01).
// 휴대폰 시험 화면(/dev/push)이 구독을 보내면 10초 뒤부터 10초 간격으로 5번 보낸다(그동안 앱을 닫아 둔다).
// 알림마다 서버 발송 시각을 담아 서비스 워커가 지연을 잰다. 구독은 저장하지 않는다(요청에 담긴 기기에만 보냄).
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** 시험 비밀번호가 이보다 짧으면 설정 오류로 보고 모든 요청을 거부한다. */
export const MIN_SPIKE_SECRET_LENGTH = 12;

/** 첫 발송까지 기다리는 시간과 간격. 합계 50초라 Vercel 함수 60초 안에 끝난다. */
export const SPIKE_PLAN = { count: 5, firstDelayMs: 10_000, intervalMs: 10_000 } as const;

/** 알림 보관 시간(초). 1분 안에 못 받으면 실패로 본다(S-07 기준). */
export const SPIKE_TTL_SECONDS = 60;

export type SpikeConfig = { publicKey: string; privateKey: string; secret: string };

/** 서버 전용 환경 변수 3개가 모두 있어야 시험 화면·발송이 열린다(NEXT_PUBLIC_ 금지, ACC-4). */
export function spikeConfig(env: Record<string, string | undefined> = process.env): SpikeConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const secret = env.PUSH_SPIKE_SECRET?.trim();
  if (!publicKey || !privateKey || !secret || secret.length < MIN_SPIKE_SECRET_LENGTH) return null;
  return { publicKey, privateKey, secret };
}

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** 길이와 상관없이 같은 시간에 비교한다. */
export function verifySpikeSecret(given: unknown, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SPIKE_SECRET_LENGTH || typeof given !== "string" || given.length === 0) return false;
  return timingSafeEqual(digest(given), digest(secret));
}

const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(64) }),
});

export const spikeRequestSchema = z.object({
  password: z.string().max(256),
  mode: z.enum(["five", "once"]),
  runId: z.string().regex(/^[a-z0-9]{6,16}$/),
  subscription: subscriptionSchema,
});

export type SpikeSubscription = z.infer<typeof subscriptionSchema>;
export type SpikeRequest = z.infer<typeof spikeRequestSchema>;

/** 서비스 워커가 받는 내용. 건강정보는 담지 않는다. */
export type SpikePayload = { runId: string; n: number; total: number; sentAt: number };

/** 발송 1건의 결과. 푸시 서비스의 상태 코드만 남긴다(410·404 = 구독 만료). */
export type SendResult = { n: number; sentAt: number; statusCode: number | null; ms: number; error?: string };

export type PushSender = (subscription: SpikeSubscription, payload: string) => Promise<{ statusCode: number }>;

/** 발송 시각(시작 기준 ms) 목록. */
export function planOffsets(mode: SpikeRequest["mode"]): number[] {
  if (mode === "once") return [0];
  return Array.from({ length: SPIKE_PLAN.count }, (_, i) => SPIKE_PLAN.firstDelayMs + i * SPIKE_PLAN.intervalMs);
}

/** 실패 응답에서 상태 코드를 꺼낸다(web-push의 WebPushError는 statusCode를 가진다). */
export function statusOf(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const code = (error as { statusCode: unknown }).statusCode;
    if (typeof code === "number") return code;
  }
  return null;
}

/** 예정 시각마다 1건씩 보낸다. 한 건이 실패해도 나머지는 보낸다. */
export async function runSends(
  request: Pick<SpikeRequest, "mode" | "runId" | "subscription">,
  deps: { send: PushSender; now: () => number; sleep: (ms: number) => Promise<void> },
): Promise<SendResult[]> {
  const offsets = planOffsets(request.mode);
  const start = deps.now();
  const results: SendResult[] = [];
  for (const [i, offset] of offsets.entries()) {
    const wait = start + offset - deps.now();
    if (wait > 0) await deps.sleep(wait);
    const sentAt = deps.now();
    const payload: SpikePayload = { runId: request.runId, n: i + 1, total: offsets.length, sentAt };
    let statusCode: number | null;
    let error: string | undefined;
    try {
      statusCode = (await deps.send(request.subscription, JSON.stringify(payload))).statusCode;
    } catch (e) {
      statusCode = statusOf(e);
      // 상태 코드가 없는 실패(설정·네트워크 오류)는 원인 첫 줄만 남긴다. 구독 주소·키는 담기지 않는다.
      if (statusCode === null) error = (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 80);
    }
    results.push({ n: i + 1, sentAt, statusCode, ms: deps.now() - sentAt, ...(error ? { error } : {}) });
  }
  return results;
}
