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
  signInCalls: [] as { email: string; password: string }[],
  signInFails: false,
  clientsCreated: 0,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: CookieAdapter }) => (state.clientsCreated++, {
    auth: {
      getClaims: async () => {
        if (state.refreshCookie) {
          options.cookies.setAll([{ name: "sb-test-auth-token", value: "refreshed", options: { path: "/" } }], {
            "cache-control": "private, no-cache, no-store, must-revalidate, max-age=0",
          });
        }
        return { data: state.claims ? { claims: state.claims } : null, error: null };
      },
      signInWithPassword: async (creds: { email: string; password: string }) => {
        state.signInCalls.push(creds);
        if (state.signInFails) return { data: null, error: new Error("invalid") };
        options.cookies.setAll([{ name: "sb-test-auth-token", value: "demo", options: { path: "/" } }]);
        return { data: {}, error: null };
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
  state.signInCalls = [];
  state.signInFails = false;
  state.clientsCreated = 0;
  delete process.env.MVP_DEMO_MODE;
  delete process.env.MVP_DEMO_AUTO_LOGIN;
  delete process.env.MVP_DEMO_EMAIL;
  delete process.env.MVP_DEMO_PASSWORD;
});

describe("[MVP 전용] 시연 계정 자동 로그인(0b 전에 삭제, MVP-SPEC B-0)", () => {
  function enableDemo() {
    process.env.MVP_DEMO_AUTO_LOGIN = "1";
    process.env.MVP_DEMO_EMAIL = "demo@example.com";
    process.env.MVP_DEMO_PASSWORD = "demo-password-1";
  }

  it("켜져 있으면 비로그인으로 /home에 와도 로그인 화면 없이 통과하고 세션 쿠키를 싣는다", async () => {
    enableDemo();
    const res = await updateSession(request("/home"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.cookies.get("sb-test-auth-token")?.value).toBe("demo");
    expect(state.signInCalls).toEqual([{ email: "demo@example.com", password: "demo-password-1" }]);
  });

  it("켜져 있으면 /login에 와도 /home으로 보낸다", async () => {
    enableDemo();
    const res = await updateSession(request("/login"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/home");
  });

  it("시연 계정 로그인이 실패하면 기존처럼 /login으로 보낸다", async () => {
    enableDemo();
    state.signInFails = true;
    const res = await updateSession(request("/home"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("스위치가 꺼져 있거나 계정 값이 없으면 자동 로그인하지 않는다", async () => {
    process.env.MVP_DEMO_EMAIL = "demo@example.com";
    process.env.MVP_DEMO_PASSWORD = "demo-password-1";
    await updateSession(request("/home"));
    process.env.MVP_DEMO_AUTO_LOGIN = "1";
    delete process.env.MVP_DEMO_PASSWORD;
    const res = await updateSession(request("/home"));
    expect(state.signInCalls).toHaveLength(0);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("이미 로그인한 사용자는 시연 계정으로 바꾸지 않는다", async () => {
    enableDemo();
    state.claims = { sub: "user-1" };
    await updateSession(request("/home"));
    expect(state.signInCalls).toHaveLength(0);
  });
});

describe("[MVP 전용] 시연 모드 MVP_DEMO_MODE(UI-1, 0b 전에 삭제)", () => {
  it("켜져 있으면 Supabase 없이 /home을 바로 통과한다(로그인 화면 없음)", async () => {
    process.env.MVP_DEMO_MODE = "1";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const res = await updateSession(request("/home"));
    expect(res.headers.get("location")).toBeNull();
    expect(state.clientsCreated).toBe(0);
  });

  it("켜져 있으면 /login에 와도 /home으로 보낸다", async () => {
    process.env.MVP_DEMO_MODE = "1";
    const res = await updateSession(request("/login"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/home");
  });

  it("값이 1이 아니면 꺼진 것으로 보고 기존 로그인 검사를 한다", async () => {
    process.env.MVP_DEMO_MODE = "true";
    const res = await updateSession(request("/home"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });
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
