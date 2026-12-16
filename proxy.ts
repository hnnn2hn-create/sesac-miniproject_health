import { GUIDE_PATH, LOGIN_PATH, START_PATH, isProtectedPath } from "@/lib/auth/routes";
import { NextResponse, type NextRequest } from "next/server";
import { isSharePath, SHARE_RESPONSE_HEADERS } from "@/lib/share/link";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (process.env.HEALTH_NAVI_LOCAL === "1" && request.headers.get("host") === "127.0.0.1:3210") {
    if (path === "/" || path === START_PATH) return NextResponse.redirect(new URL("/local", request.url));
    if (path === "/local" || path.startsWith("/local/")) {
      const response = NextResponse.next();
      response.headers.set("X-Frame-Options", "DENY");
      return response;
    }
    if (isProtectedPath(path) || isSharePath(path) || path === LOGIN_PATH) {
      return NextResponse.redirect(new URL("/local", request.url), 303);
    }
  }
  if (path === GUIDE_PATH || path === "/presentation" || (path === "/" && process.env.PRESENTATION_HOME === "1")) {
    return NextResponse.next();
  }
  const sharePath = isSharePath(path);
  let response: NextResponse;
  if (hasSupabaseEnv()) {
    response = await updateSession(request);
  } else if (sharePath || isProtectedPath(path) || path === LOGIN_PATH || path.startsWith(LOGIN_PATH + "/")) {
    response = NextResponse.redirect(new URL(START_PATH, request.url), 303);
  } else {
    response = NextResponse.next();
  }
  // 공개 카드(/s/[token])·가족 초대(/invite/[token])의 GET·POST 응답에는 헤더 3종을 붙인다(F-04-R5, AC-F04-5).
  if (sharePath) {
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
