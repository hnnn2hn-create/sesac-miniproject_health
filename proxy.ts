import { GUIDE_PATH } from "@/lib/auth/routes";
import { NextResponse, type NextRequest } from "next/server";
import { isSharePath, SHARE_RESPONSE_HEADERS } from "@/lib/share/link";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === GUIDE_PATH || path === "/presentation" || (path === "/" && process.env.PRESENTATION_HOME === "1")) {
    return NextResponse.next();
  }
  const response = await updateSession(request);
  // 공개 카드(/s/[token])·가족 초대(/invite/[token])의 GET·POST 응답에는 헤더 3종을 붙인다(F-04-R5, AC-F04-5).
  if (isSharePath(request.nextUrl.pathname)) {
    for (const [name, value] of Object.entries(SHARE_RESPONSE_HEADERS)) response.headers.set(name, value);
  }
  return response;
}

export const config = {
  matcher: [
    // 정적 파일·이미지·manifest를 뺀 모든 경로에서 세션을 갱신한다.
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
