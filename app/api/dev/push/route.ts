// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 웹 푸시 시험 발송(PRD 9.2 S-07).
// mode "five": 응답을 먼저 보내고 10초 뒤부터 10초 간격으로 5번 보낸다(그동안 휴대폰 앱을 닫아 둔다).
// mode "once": 바로 1번 보내고 푸시 서비스 상태 코드를 돌려준다(구독을 끊은 뒤 410 확인용).
import { after } from "next/server";
import { sendNotification } from "web-push";
import {
  runSends,
  spikeConfig,
  spikeRequestSchema,
  SPIKE_TTL_SECONDS,
  verifySpikeSecret,
  type PushSender,
  type SpikeConfig,
} from "@/lib/spike/push";

export const maxDuration = 60;

const error = (status: number, code: string) => Response.json({ error: { code } }, { status });

/** subject는 https 또는 mailto만 된다. 배포 주소(https)를 쓰고, 내 컴퓨터(http://localhost)에서는 예시 주소로 대신한다.
 *  Apple은 localhost subject를 거부하지만 아이폰 시험은 배포 주소에서만 한다. */
function vapidSubject(origin: string): string {
  return origin.startsWith("https://") ? origin : "mailto:push-spike@example.com";
}

function sender(config: SpikeConfig, origin: string): PushSender {
  return (subscription, payload) =>
    sendNotification(subscription, payload, {
      TTL: SPIKE_TTL_SECONDS,
      urgency: "high",
      timeout: 10_000,
      vapidDetails: { subject: vapidSubject(origin), publicKey: config.publicKey, privateKey: config.privateKey },
    });
}

export async function POST(request: Request) {
  const config = spikeConfig();
  if (!config) return error(404, "not_configured");
  const parsed = spikeRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error(400, "invalid");
  if (!verifySpikeSecret(parsed.data.password, config.secret)) return error(401, "unauthorized");

  const deps = {
    send: sender(config, new URL(request.url).origin),
    now: () => Date.now(),
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  };

  if (parsed.data.mode === "once") {
    const [result] = await runSends(parsed.data, deps);
    return Response.json({ serverNow: Date.now(), results: [result] });
  }

  after(async () => {
    const results = await runSends(parsed.data, deps).catch(() => []);
    // Vercel 로그에는 상태 코드·걸린 시간만 남긴다(구독 주소는 남기지 않음).
    console.log("push-spike", parsed.data.runId, JSON.stringify(results.map((r) => [r.n, r.statusCode, r.ms])));
  });
  return Response.json({ serverNow: Date.now(), scheduled: true });
}
