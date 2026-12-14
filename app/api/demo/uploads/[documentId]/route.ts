// [MVP 전용 — 0b B-0에서 삭제] 업로드한 서류의 상태 조회(F-01-R13: 화면은 documents.status만 본다).
import { NextResponse } from "next/server";
import { dataErrorResponse, demoRepository } from "@/lib/demo/api";

export async function GET(request: Request, ctx: { params: Promise<{ documentId: string }> }) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const { documentId } = await ctx.params;
  try {
    return NextResponse.json(await repo.getUploadStatus(documentId), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return dataErrorResponse(e);
  }
}
