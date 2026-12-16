import { createClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import CardPage from "@/app/card/page";
import { GET as downloadCard } from "@/app/card/pdf/route";
import { createShareLinkAction } from "@/app/card/share/actions";
import { buildCard } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import { readCardLinks } from "@/lib/data/card";

const state = vi.hoisted(() => ({ allowed: true, editable: true, signedIn: true, requests: [] as { url: URL; body: unknown }[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/data/home", () => ({
  readProfileContext: async () => state.signedIn ? {
    supabase: client, profiles: [profile], selected: { ...profile, can_edit: state.editable }, claims: { sub: "person" },
  } : null,
}));

const profile = {
  profile: { id: "own", account_user_id: "person", display_name: "가상환자", birth_date: "1956-12-16" },
  can_edit: true, is_self: true, relation_label: null,
};
const token = "abcdefghijklmnop1234567890";
const card = buildCard({ records: [], medications: [], symptoms: [], selfReports: [] }, new Date("2026-12-16T01:30:00Z"));
const client = createClient("http://127.0.0.1:54321", "local-card-key", {
  auth: { persistSession: false },
  global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    state.requests.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (!state.allowed) return Response.json({ code: "42501", message: "denied" }, { status: 403 });
    if (url.pathname.endsWith("/build_card")) return Response.json(card);
    if (url.pathname.endsWith("/create_share_link")) return Response.json([{ link_id: "link", token }]);
    if (url.pathname.endsWith("/share_links")) return Response.json([{ id: "link", created_by: "person", has_pin: true }]);
    return Response.json({ code: "unknown" }, { status: 404 });
  } },
});
beforeEach(() => { state.allowed = true; state.editable = true; state.signedIn = true; state.requests.length = 0; });

it("B-0 실제 카드와 PDF가 사용자 세션의 동일 DB 집계 함수를 사용한다", async () => {
  const html = renderToStaticMarkup(await CardPage());
  expect(html).toContain("가상환자");
  expect(html).toContain("D 알레르기·과거력");
  expect(html).toContain(ko.demo.card.disclaimer);
  const response = await downloadCard(new Request("http://localhost/card/pdf?profile=own"));
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  expect(state.requests).toHaveLength(2);
  for (const { url, body } of state.requests) {
    expect(url.pathname).toMatch(/\/build_card$/);
    expect(body).toMatchObject({ p_profile_id: "own", p_as_of: expect.any(String) });
  }
});

it("B-0 조회 불가 또는 세션 없음이면 PDF에 건강정보를 넣지 않는다", async () => {
  expect((await downloadCard(new Request("http://localhost/card/pdf?profile=foreign"))).status).toBe(404);
  expect(state.requests).toHaveLength(0);
  state.allowed = false;
  expect((await downloadCard(new Request("http://localhost/card/pdf?profile=own"))).status).toBe(404);
  state.signedIn = false;
  expect((await downloadCard(new Request("http://localhost/card/pdf?profile=own"))).status).toBe(401);
  expect(state.requests).toHaveLength(1);
});

it("B-0 편집 권한과 선택 프로필을 다시 확인하고 공유 토큰을 상대 경로로 돌려준다", async () => {
  const initial = { url: null, error: null };
  const form = new FormData();
  form.set("profileId", "foreign");
  form.set("ttl", "24");
  form.set("pin", "123456");
  expect((await createShareLinkAction(initial, form)).url).toBeNull();
  form.set("profileId", "own");
  state.editable = false;
  expect((await createShareLinkAction(initial, form)).url).toBeNull();
  expect(state.requests).toHaveLength(0);

  state.editable = true;
  expect(await createShareLinkAction(initial, form)).toEqual({ url: "/s/" + token, error: null });
  expect(state.requests[0].body).toEqual({ p_profile_id: "own", p_ttl_hours: 24, p_pin: "123456" });
  expect(await readCardLinks(client, "own", [profile])).toEqual([
    { id: "link", created_by: "person", has_pin: true, created_by_name: profile.profile.display_name },
  ]);
  const columns = state.requests[1].url.searchParams.get("select");
  expect(columns).not.toMatch(/token_hash|pin_hash|card_snapshot/);
});
