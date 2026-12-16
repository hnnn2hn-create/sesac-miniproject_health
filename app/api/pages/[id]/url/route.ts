// 페이지 이미지 30초 URL 발급(PRD 8.5, F-04-R8). 사용자 세션으로 can_view_page를 확인한 뒤에만 서명 URL 모듈을 부른다.
import { NextResponse } from "next/server";
import { createPageSignedUrl, SIGNED_URL_TTL_SECONDS } from "@/lib/server/signed-url";
import { getCurrentClaims } from "@/lib/supabase/server";

const notFound = () => NextResponse.json({ error: { code: "not_found" } }, { status: 404 });
const noStore = { "Cache-Control": "no-store" };

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const { data: path, error } = await supabase.rpc("can_view_page", { p_page_id: id });
  if (error || typeof path !== "string") return notFound();
  const url = await createPageSignedUrl(path);
  return NextResponse.json({ url, expiresIn: SIGNED_URL_TTL_SECONDS }, { headers: noStore });
}
