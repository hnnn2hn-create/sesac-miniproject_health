// /api/internal/jobs 요청 처리(PRD 9장 "작업 큐", S-01). pg_net(트리거·cron)이 공유 비밀을 Bearer 헤더로 보낸다.
// 비밀이 없거나 다르면 401이고 아무 작업도 하지 않는다. 응답에는 처리 개수와 결과 코드만 담는다(NFR-07).
import { createHash, timingSafeEqual } from "node:crypto";
import { runWorker, type RunOptions, type WorkerBackend } from "./run";

/** 서버 비밀이 이보다 짧으면 설정 오류로 보고 모든 호출을 거부한다. */
export const MIN_SECRET_LENGTH = 32;

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** 길이와 상관없이 같은 시간에 비교한다. */
export function verifyWorkerSecret(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LENGTH || !authorization) return false;
  const match = /^Bearer (.+)$/.exec(authorization);
  if (!match) return false;
  return timingSafeEqual(digest(match[1]), digest(secret));
}

export async function handleWorkerRequest(
  request: Request,
  deps: { secret: string | undefined; backend: () => WorkerBackend; options?: RunOptions },
): Promise<Response> {
  if (!verifyWorkerSecret(request.headers.get("authorization"), deps.secret)) {
    return Response.json({ error: { code: "unauthorized" } }, { status: 401 });
  }
  const logs = await runWorker(deps.backend(), deps.options);
  return Response.json({
    processed: logs.length,
    jobs: logs.map((l) => ({ kind: l.kind, outcome: l.outcome, ms: l.ms })),
  });
}
