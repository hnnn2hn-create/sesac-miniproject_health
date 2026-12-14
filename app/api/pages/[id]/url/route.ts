// 페이지 이미지 30초 URL 발급(PRD 8.5, F-04-R8). 사용자 세션으로 can_view_page를 확인한 뒤에만 서명 URL 모듈을 부른다.
// [MVP 전용] 시연 모드는 같은 확인을 메모리 저장소로 한다. 시연에는 Supabase Storage가 없어
// 가림 확인(S1-4)이 끝난 페이지만 시연 이미지 경로를 준다. 지금은 가림 확인 전이라 모두 404다.
import { NextResponse } from "next/server";
import { getRepository } from "@/lib/data";
import { isDemoMode } from "@/lib/demo/mode";
import { createPageSignedUrl, SIGNED_URL_TTL_SECONDS } from "@/lib/server/signed-url";
import { getCurrentClaims } from "@/lib/supabase/server";

const notFound = () => NextResponse.json({ error: { code: "not_found" } }, { status: 404 });
const noStore = { "Cache-Control": "no-store" };

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;

  if (isDemoMode()) {
    const path = await getRepository().canViewPage(id);
    if (!path) return notFound();
    return NextResponse.json(
      { url: `/api/demo/pages/${encodeURIComponent(id)}/image`, expiresIn: SIGNED_URL_TTL_SECONDS },
      { headers: noStore },
    );
  }

  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  const { data: path, error } = await supabase.rpc("can_view_page", { p_page_id: id });
  if (error || typeof path !== "string") return notFound();
  const url = await createPageSignedUrl(path);
  return NextResponse.json({ url, expiresIn: SIGNED_URL_TTL_SECONDS }, { headers: noStore });
}
