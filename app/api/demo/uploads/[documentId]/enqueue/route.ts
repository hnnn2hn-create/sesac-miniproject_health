// [MVP 전용 — 0b B-0에서 삭제] 업로드 3단계: enqueue_mask_check(F-01-R13 ③, 8.4) 뒤 워커 실행(S1-4).
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { dataErrorResponse, demoRepository, jsonError } from "@/lib/demo/api";
import { runDemoWorker } from "@/lib/demo/worker";

const bodySchema = z.object({ pageCount: z.number().int().min(1).max(10) }).strict();

export async function POST(request: Request, ctx: { params: Promise<{ documentId: string }> }) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const { documentId } = await ctx.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid", "요청 형식이 올바르지 않습니다.");
  try {
    const doc = await repo.enqueueMaskCheck(documentId, parsed.data.pageCount);
    // 응답은 작업 등록까지만(AC-F01-11). 가림 확인은 응답을 보낸 뒤 돈다(실제 환경의 트리거 즉시 호출 대신).
    after(async () => {
      await runDemoWorker().catch(() => undefined);
    });
    return NextResponse.json({ documentId: doc.id, status: doc.status });
  } catch (e) {
    return dataErrorResponse(e);
  }
}
