import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import StartPage from "@/app/start/page";
import { startWithoutAccount } from "@/app/start/actions";

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string },
  signInAnonymously: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({
    claims: state.claims,
    supabase: { auth: { signInAnonymously: state.signInAnonymously } },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  state.claims = null;
  state.signInAnonymously.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

it("시작 화면을 열면 가입 없는 버튼이 보이고 세션 생성은 제출할 때만 한다", async () => {
  const html = renderToStaticMarkup(await StartPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("가입 없이 시작");
  expect(html).not.toContain('name="email"');
  expect(html).not.toContain('name="password"');
  expect(state.signInAnonymously).not.toHaveBeenCalled();

  state.signInAnonymously.mockResolvedValue({ data: { session: {} }, error: null });
  await expect(startWithoutAccount()).rejects.toMatchObject({ digest: expect.stringContaining(";/home;") });
  expect(state.signInAnonymously).toHaveBeenCalledOnce();
});

it("기존 세션을 보존하고, 신규 익명 세션이 실패하면 시작 화면에서 안내한다", async () => {
  state.claims = { sub: "existing" };
  await expect(startWithoutAccount()).rejects.toMatchObject({ digest: expect.stringContaining(";/home;") });
  expect(state.signInAnonymously).not.toHaveBeenCalled();

  state.claims = null;
  state.signInAnonymously.mockResolvedValue({ data: { session: null }, error: new Error("disabled") });
  await expect(startWithoutAccount()).rejects.toMatchObject({ digest: expect.stringContaining(";/start?error=session;") });
  const html = renderToStaticMarkup(await StartPage({ searchParams: Promise.resolve({ error: "session" }) }));
  expect(html).toContain('role="alert"');
});

it("저장소가 연결되지 않았으면 사용 안내를 보여 주고 세션 생성도 막는다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  const html = renderToStaticMarkup(await StartPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("건강 기록 저장을 준비 중입니다");
  expect(html).toContain('href="/guide"');
  expect(html).not.toContain("가입 없이 시작");
  await expect(startWithoutAccount()).rejects.toMatchObject({ digest: expect.stringContaining(";/start;") });
  expect(state.signInAnonymously).not.toHaveBeenCalled();
});
