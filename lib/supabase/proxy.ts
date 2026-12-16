import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { HOME_PATH, START_PATH, isLoginPath, isProtectedPath } from "@/lib/auth/routes";
import { supabaseEnv } from "./env";

const CACHE_HEADERS = ["cache-control", "expires", "pragma"] as const;

// 리다이렉트 응답에도 갱신된 세션 쿠키와 캐시 헤더를 옮긴다.
function redirectWithSession(request: NextRequest, from: NextResponse, pathname: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  for (const header of CACHE_HEADERS) {
    const value = from.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  return redirect;
}

// 매 요청마다 세션 토큰을 갱신하고(getClaims), 보호 경로의 비로그인 접근을 시작 화면으로 보낸다.
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  const { url, anonKey } = supabaseEnv();

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(cacheHeaders ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // createServerClient와 getClaims() 사이에 다른 코드를 넣지 않는다(세션 갱신 순서).
  const { data, error } = await supabase.auth.getClaims();
  const signedIn = !error && Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;

  if (!signedIn && isProtectedPath(pathname)) {
    return redirectWithSession(request, response, START_PATH);
  }
  if (signedIn && isLoginPath(pathname)) {
    return redirectWithSession(request, response, HOME_PATH);
  }
  return response;
}
