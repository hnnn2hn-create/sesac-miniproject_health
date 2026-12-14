// [MVP 전용 — 0b B-0에서 삭제] 시연 모드의 "서명 URL" 대신 쓰는 이미지 경로. 매 요청마다 can_view_page와 같은 확인을 다시 한다.
import { readFileSync } from "node:fs";
import { demoRepository, jsonError } from "@/lib/demo/api";
import { resolveObjectPath } from "@/lib/demo/object-store";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const { id } = await ctx.params;
  const path = await repo.canViewPage(id);
  if (!path) return jsonError(404, "not_found", "볼 수 없는 페이지입니다.");
  return new Response(readFileSync(resolveObjectPath(path)), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" },
  });
}
