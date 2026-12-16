import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import HomePage from "@/app/home/page";
import { createHomeProfile, selectHomeProfile } from "@/app/home/actions";
import { ko } from "@/lib/copy/ko";

const state = vi.hoisted(() => ({
  signedIn: true,
  selected: "",
  profiles: [] as unknown[],
  requests: [] as URL[],
  setCookie: vi.fn(),
  profileRpc: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: state.selected }), set: state.setCookie }),
}));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({ supabase: client, claims: state.signedIn ? { sub: "self-user" } : null }),
}));

const client = createClient("http://127.0.0.1:54321", "local-test-key", {
  auth: { persistSession: false },
  global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    state.requests.push(url);
    if (url.pathname.endsWith("/profile_access")) return Response.json(state.profiles);
    if (url.pathname.endsWith("/documents")) {
      return Response.json([{ id: "rx", document_type: "prescription", status: "needs_review" }]);
    }
    if (url.pathname.endsWith("/medication_doses")) {
      return Response.json([{
        id: "dose", scheduled_at: "2026-12-16T08:00:00+09:00", medications: { drug_name_raw: "가상정" },
        medication_logs: [{ checked_by: "self-user", taken_at: "2026-12-16T08:10:00+09:00" }],
      }]);
    }
    if (url.pathname.endsWith("/rpc/create_own_profile")) {
      state.profileRpc(JSON.parse(String(init?.body)));
      return Response.json("own");
    }
    return Response.json({ message: "Unknown test route" }, { status: 404 });
  } },
});
const page = () => HomePage({ searchParams: Promise.resolve({}) });
const access = (id: string, user: string, name: string) => ({
  can_edit: user === "self-user",
  profiles: { id, account_user_id: user, display_name: name, birth_date: "1980-01-01" },
});

beforeEach(() => {
  state.signedIn = true;
  state.selected = "";
  state.requests = [];
  state.profiles = [access("dad", "dad-user", "가상가족"), access("own", "self-user", "가상본인")];
  state.setCookie.mockClear();
  state.profileRpc.mockClear();
});

it("B-0 로그인 후 허용된 가족 프로필의 홈 기록을 표시한다", async () => {
  state.selected = "dad";
  const html = renderToStaticMarkup(await page());
  expect(html).toContain("가상본인님");
  expect(html).toContain("가상가족의 기록");
  expect(html).toContain("가상정");
  expect(html).toContain("가상본인, 08:10");
  expect(html).toContain(ko.home.preparing);
  expect(html).not.toContain(ko.demo.banner);
  expect(html).not.toContain('href="/documents/new"');
  const [accessQuery, ...queries] = state.requests;
  expect(accessQuery.searchParams.get("user_id")).toBe("eq.self-user");
  expect(accessQuery.searchParams.get("revoked_at")).toBe("is.null");
  expect(queries.map(url => url.searchParams.get("profile_id") ?? url.searchParams.get("medications.profile_id")))
    .toEqual(["eq.dad", "eq.dad"]);
  const dose = queries.find(url => url.pathname.endsWith("/medication_doses"))!;
  expect(dose.searchParams.getAll("scheduled_at")).toEqual([
    expect.stringMatching(/^gte\.\d{4}-\d{2}-\d{2}T00:00:00\+09:00$/),
    expect.stringMatching(/^lt\.\d{4}-\d{2}-\d{2}T00:00:00\+09:00$/),
  ]);
  expect(dose.searchParams.get("medication_logs.canceled_at")).toBe("is.null");
});

it("B-0 접근 권한 없는 프로필 쿠키와 전환 요청은 적용되지 않는다", async () => {
  state.selected = "foreign";
  const html = renderToStaticMarkup(await page());
  expect(html).toContain("가상본인의 기록");
  const form = new FormData();
  form.set("profileId", "foreign");
  await expect(selectHomeProfile(form)).rejects.toMatchObject({ digest: expect.stringContaining("/home") });
  expect(state.setCookie).not.toHaveBeenCalled();

  state.signedIn = false;
  const before = state.requests.length;
  await expect(page()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
  expect(state.requests).toHaveLength(before);
});

it("B-0 프로필이 없는 기존 계정은 홈에서 본인 프로필을 등록하고 동의 화면으로 간다", async () => {
  state.profiles = [];
  expect(renderToStaticMarkup(await page())).toContain(ko.home.createProfile);
  const form = new FormData();
  form.set("displayName", " 가상본인 ");
  form.set("birthDate", "1980-01-01");
  await expect(createHomeProfile(form)).rejects.toMatchObject({ digest: expect.stringContaining("/consent") });
  expect(state.profileRpc).toHaveBeenCalledWith({ display_name: "가상본인", birth_date: "1980-01-01" });
});
