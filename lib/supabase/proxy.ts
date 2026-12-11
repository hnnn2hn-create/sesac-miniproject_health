import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { HOME_PATH, LOGIN_PATH, isLoginPath, isProtectedPath } from "@/lib/auth/routes";
import { mvpDemoCredentials } from "@/lib/auth/mvp-demo-login";
import { isDemoMode } from "@/lib/demo/mode";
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

// 매 요청마다 세션 토큰을 갱신하고(getClaims), 보호 경로의 비로그인 접근을 로그인으로 보낸다.
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  // [MVP 전용 — 0b 전에 삭제(MVP-SPEC B-0)] 시연 모드(ACC-7): DB 없이 seed의 현재 사용자로 본다.
  // Supabase를 부르지 않고, 로그인 화면으로 오면 홈으로 보낸다.
  if (isDemoMode()) {
    if (isLoginPath(request.nextUrl.pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = HOME_PATH;
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request });
  }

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
  let signedIn = !error && Boolean(data?.claims?.sub);
  const { pathname } = request.nextUrl;

  // [MVP 전용 — 0b 전에 삭제(MVP-SPEC B-0)] 시연 계정 자동 로그인으로 로그인 화면을 건너뛴다.
  const demo = mvpDemoCredentials();
  if (!signedIn && demo && (isProtectedPath(pathname) || isLoginPath(pathname))) {
    const { error: demoError } = await supabase.auth.signInWithPassword(demo);
    signedIn = !demoError;
  }

  if (!signedIn && isProtectedPath(pathname)) {
    return redirectWithSession(request, response, LOGIN_PATH);
  }
  if (signedIn && isLoginPath(pathname)) {
    return redirectWithSession(request, response, HOME_PATH);
  }
  return response;
}
