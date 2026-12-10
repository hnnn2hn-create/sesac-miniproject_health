import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type CookieAdapter = {
  getAll: () => { name: string; value: string }[];
  setAll: (cookies: { name: string; value: string; options?: object }[], headers?: Record<string, string>) => void;
};

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string },
  refreshCookie: false,
  getSessionCalls: 0,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: CookieAdapter }) => ({
    auth: {
      getClaims: async () => {
        if (state.refreshCookie) {
          options.cookies.setAll([{ name: "sb-test-auth-token", value: "refreshed", options: { path: "/" } }], {
            "cache-control": "private, no-cache, no-store, must-revalidate, max-age=0",
          });
        }
        return { data: state.claims ? { claims: state.claims } : null, error: null };
      },
      getSession: async () => {
        state.getSessionCalls += 1;
        return { data: { session: null }, error: null };
      },
    },
  }),
}));

const { updateSession } = await import("@/lib/supabase/proxy");

function request(path: string) {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  state.claims = null;
  state.refreshCookie = false;
  state.getSessionCalls = 0;
});

describe("proxy.ts 세션 갱신과 보호 경로(S1-0)", () => {
  it("비로그인으로 보호 경로 /home에 오면 /login으로 이동", async () => {
    const res = await updateSession(request("/home"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("비로그인으로 보호 경로 하위(/settings)에 와도 /login으로 이동", async () => {
    const res = await updateSession(request("/settings?x=1"));
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.search).toBe("");
  });

  it("로그인 후에는 보호 경로 /home에 접근 가능", async () => {
    state.claims = { sub: "user-1" };
    const res = await updateSession(request("/home"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("로그인한 사용자가 /login에 오면 /home으로 이동", async () => {
    state.claims = { sub: "user-1" };
    const res = await updateSession(request("/login"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/home");
  });

  it("보호하지 않는 경로(/login)는 비로그인도 통과", async () => {
    const res = await updateSession(request("/login"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("/homepage처럼 접두사만 같은 경로는 보호 경로가 아니다", async () => {
    const res = await updateSession(request("/homepage"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("갱신된 세션 쿠키와 캐시 헤더를 응답에 싣고 getSession()은 부르지 않는다", async () => {
    state.claims = { sub: "user-1" };
    state.refreshCookie = true;
    const res = await updateSession(request("/home"));
    expect(res.cookies.get("sb-test-auth-token")?.value).toBe("refreshed");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(state.getSessionCalls).toBe(0);
  });

  it("세션이 만료되어 리다이렉트할 때도 정리된 쿠키를 함께 보낸다", async () => {
    state.refreshCookie = true;
    const res = await updateSession(request("/home"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(res.cookies.get("sb-test-auth-token")?.value).toBe("refreshed");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
