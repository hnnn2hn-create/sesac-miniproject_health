// S3-2 공유 링크(F-04-R5·R6·R7·R7b·R9·R10·R12·R14): 시연 저장소(DB 함수와 같은 규칙), 공개 화면 PUB-01, 공유 관리 SCR-09, 응답 헤더.
// DB 쪽(RLS 계정 교차·TR-3·직접 쓰기 거부·PIN 잠금)은 supabase/tests/15_share_links.test.sql이 본다.
import { violations } from "@/lib/copy/banned-phrases";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { NextResponse, NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareScreen } from "@/components/demo/screens/share";
import { PublicCardView } from "@/components/public/card-gate";
import { buildCard, cardHash } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import type { Repository } from "@/lib/data/repository";
import type { AccessibleProfile, DemoStore, Medication } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { DEFAULT_SHARE_TTL_HOURS, hashShareToken, isTokenShaped, SHARE_RESPONSE_HEADERS, SHARE_TTL_HOURS } from "@/lib/share/link";

// 공개 페이지·서버 동작이 부르는 저장소를 시험용 메모리 저장소로 바꾸고, 호출 수를 센다(AC-F04-15).
const spy = vi.hoisted(() => ({ calls: 0, repo: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: { p_token_hash: string; p_pin: string | null }) => {
      expect(name).toBe("resolve_share_link");
      spy.calls += 1;
      const { status, card } = await (spy.repo as Repository).resolveShareLink(args.p_token_hash, args.p_pin);
      return { data: [{ status, card_snapshot: card }], error: null };
    },
  }),
}));
vi.mock("@/lib/supabase/proxy", () => ({
  updateSession: async () => NextResponse.next(),
}));

const { default: PublicCardPage } = await import("@/app/s/[token]/page");
const { openSharedCardAction } = await import("@/app/s/[token]/actions");
const { proxy } = await import("@/proxy");

const TODAY = "2026-12-11";
const A_FIXED = "앱에 등록된 약만 표시됩니다. 처방전 없이 드시는 약은 따로 확인하세요";
const DISCLAIMER = "이 카드는 사용자가 확인한 서류 내용과 자가 보고를 정리한 것으로, 의학적 판단을 제공하지 않습니다";
const P = "p-youngsoo";
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const count = (s: string, sub: string) => s.split(sub).length - 1;
const noop = async () => {};

/** 한 저장소를 여러 사용자가 나눠 쓴다(계정 교차). clock은 시험이 바꾼다. */
function world(mutate: (s: SeedInput) => void = () => {}) {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  mutate(seed);
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const store = r.store;
  store.share_links = [];
  store.audit_logs = [];
  const clock = { now: new Date("2026-12-11T03:00:00Z") };
  const as = (userId: string): Repository => createMemoryRepository({ ...store, current_user_id: userId } as DemoStore, { now: () => clock.now });
  return { store, clock, as, jieun: as("u-jieun"), youngsoo: as("u-youngsoo"), jihun: as("u-jihun") };
}

const viewOnlyJihun = (s: SeedInput) => {
  const f = s.family.find((x) => x.member === "jihun");
  if (f) f.preset = "view";
  s.dose_checks = s.dose_checks.filter((d) => d.checked_by !== "jihun");
};

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  spy.calls = 0;
  spy.repo = null;
});

describe("S3-2 공유 링크 만들기(create_share_link)", () => {
  it("AC-F04-8 보기 전용 가족은 링크 생성이 서버에서 거부되고 share_links는 0행", async () => {
    const w = world(viewOnlyJihun);
    await expect(w.jihun.createShareLink(P, { ttlHours: 24, pin: null })).rejects.toMatchObject({ code: "forbidden" });
    expect(w.store.share_links).toHaveLength(0);
  });

  it("AC-F04-8(화면) 보기 전용이면 SCR-09의 링크 만들기 버튼이 비활성", async () => {
    const w = world(viewOnlyJihun);
    const selected = (await w.jihun.listProfiles()).find((p) => p.profile.id === P) as AccessibleProfile;
    const out = html(
      <ShareScreen selected={selected} meId="u-jihun" links={[]} now={w.clock.now} create={async () => ({ url: null, error: null })}
        revoke={noop} unlock={noop} ttlOptions={SHARE_TTL_HOURS} defaultTtl={DEFAULT_SHARE_TTL_HOURS} />,
    );
    expect(out).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${ko.demo.share.create}</button>`));
    expect(out).toContain(ko.demo.share.viewOnly);
  });

  it("AC-F04-18 기간을 고르지 않으면(기본 24시간) expires_at = 생성 시각 + 24시간", async () => {
    const w = world();
    const { link } = await w.jieun.createShareLink(P, { ttlHours: DEFAULT_SHARE_TTL_HOURS, pin: null });
    expect(Date.parse(link.expires_at) - Date.parse(link.created_at)).toBe(24 * 3_600_000);
    expect(link.created_at).toBe(w.clock.now.toISOString());
  });

  it("F-04-R5 토큰은 256비트 난수(base64url 43자)이고 저장소에는 SHA-256 해시만 남는다", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "123456" });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isTokenShaped(token)).toBe(true);
    const saved = JSON.stringify(w.store);
    expect(saved).not.toContain(token);
    expect(saved).not.toContain("123456");
    expect(w.store.share_links?.[0].token_hash).toBe(createHash("sha256").update(token).digest("hex"));
  });

  it("F-04-R6·R14 유효기간은 1·6·24시간, PIN은 숫자 6자리만", async () => {
    const w = world();
    await expect(w.jieun.createShareLink(P, { ttlHours: 48, pin: null })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.jieun.createShareLink(P, { ttlHours: 24, pin: "12345" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.jieun.createShareLink(P, { ttlHours: 24, pin: "abcdef" })).rejects.toMatchObject({ code: "invalid" });
    expect(w.store.share_links).toHaveLength(0);
  });

  it("AC-F04-2 스냅샷의 카드는 같은 as_of로 다시 집계한 카드와 해시가 같고, 만든 뒤 바뀐 데이터는 스냅샷에 없다(F-04-R12)", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    const snapshot = w.store.share_links?.[0].card_snapshot;
    if (!snapshot) throw new Error("no snapshot");
    const card: Partial<typeof snapshot> = { ...snapshot };
    delete card.subject;
    expect(cardHash(card as typeof snapshot)).toBe(cardHash(await w.jieun.getCard(P, w.clock.now)));
    await w.jieun.addSymptom(P, { body_part: "가상허리", severity: 5, started_on: TODAY, note: "만든 뒤 적은 메모", include_in_card: true });
    const opened = await w.jieun.resolveShareLink(hashShareToken(token), null);
    expect(opened.status).toBe("ok");
    expect(JSON.stringify(opened.card)).not.toContain("만든 뒤 적은 메모");
    expect(JSON.stringify(await w.jieun.getCard(P, w.clock.now))).toContain("만든 뒤 적은 메모");
  });
});

describe("S3-2 공개 화면 PUB-01(/s/[token])", () => {
  it("AC-F04-15 GET만 3번 보내면 저장소를 부르지 않아 view_count 0, 열람 기록 0건, 카드 내용도 없음", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    spy.repo = w.as("u-jieun");
    for (let i = 0; i < 3; i += 1) {
      const out = html(await PublicCardPage({ params: Promise.resolve({ token }) }));
      expect(out).toContain(ko.publicCard.open);
      expect(out).not.toContain("김영수");
      expect(out).not.toContain("암로디핀");
    }
    expect(spy.calls).toBe(0);
    expect(w.store.share_links?.[0].view_count).toBe(0);
    expect(w.store.audit_logs?.filter((a) => a.action.startsWith("share_link.") && a.action !== "share_link.create")).toEqual([]);
  });

  it("F-04-R7b 버튼 POST(서버 동작)에서만 열람: ok면 카드, view_count 1, 열람 기록은 share_link 주체로 1건", async () => {
    const w = world();
    const { link, token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    spy.repo = w.as("u-jieun");
    const state = await openSharedCardAction({ status: null, card: null }, form({ token }));
    expect(state.status).toBe("ok");
    expect(state.card?.subject.display_name).toBe("김영수");
    expect(w.store.share_links?.[0].view_count).toBe(1);
    expect(w.store.audit_logs?.filter((a) => a.action === "share_link.view")).toEqual([
      expect.objectContaining({ actor_user_id: `share_link:${link.id}`, profile_id: P }),
    ]);
  });

  it("AC-F04-5 공개 카드에는 원본 서류·앱 안 링크가 0건이고, /s/ 응답에는 헤더 3종(GET·POST 모두)", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    const opened = await w.jieun.resolveShareLink(hashShareToken(token), null);
    const out = html(<PublicCardView state={opened} token={token} />);
    expect(out).toContain("암로디핀베실산염정 5mg");
    expect(count(out, "href=")).toBe(0);
    expect(out).not.toMatch(/\/api\/pages|\/timeline|storage|signed/i);
    for (const method of ["GET", "POST"]) {
      const res = await proxy(new NextRequest(`http://localhost/s/${token}`, { method }));
      for (const [name, value] of Object.entries(SHARE_RESPONSE_HEADERS)) expect(res.headers.get(name)).toBe(value);
    }
    expect(SHARE_RESPONSE_HEADERS["Cache-Control"]).toContain("no-store");
    expect(SHARE_RESPONSE_HEADERS["Referrer-Policy"]).toBe("no-referrer");
    expect(SHARE_RESPONSE_HEADERS["X-Robots-Tag"]).toContain("noindex");
    const other = await proxy(new NextRequest("http://localhost/home"));
    expect(other.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("AC-F04-9 PUB-01에 F-04-R13 고정 문구·면책 문구가 원문 그대로 각 1회, 직접 등록 약에는 \"환자 자가 보고\" 라벨", async () => {
    const w = world();
    const self: Medication = {
      id: "m-self", profile_id: P, source_record_ids: [], source_kind: "self_report", drug_name_raw: "가상 영양제", dose_per_time: 1, dose_unit: "정",
      times_per_day: 1, total_days: null, instructions_raw: null, is_prn: false, course_start: "2026-12-01", expected_end_date: null, status: "active",
      status_confirmed_at: "2026-12-05T09:00:00+09:00", include_in_card: true,
    };
    w.store.medications.push(self);
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    const out = html(<PublicCardView state={await w.jieun.resolveShareLink(hashShareToken(token), null)} token={token} />);
    expect(violations("share", out.replace(/<[^>]*>/g, ""))).toEqual([]);
    expect(count(out, A_FIXED)).toBe(1);
    expect(count(out, DISCLAIMER)).toBe(1);
    expect(out).toContain("가상 영양제");
    expect(out).toContain("[환자 자가 보고(2026-12-05)]");
    expect(out).toContain(ko.demo.card.generatedAt("2026-12-11T12:00:00+09:00"));
  });

  it("AC-F04-3 만료·폐기 링크는 카드 없이 차단 화면, 열람 시도는 감사 기록에 남는다", async () => {
    const w = world();
    const expired = await w.jieun.createShareLink(P, { ttlHours: 1, pin: null });
    const revoked = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    await w.jieun.revokeShareLink(revoked.link.id);
    w.clock.now = new Date(w.clock.now.getTime() + 2 * 3_600_000);
    spy.repo = w.as("u-jieun");
    for (const [token, status] of [[expired.token, "expired"], [revoked.token, "revoked"]] as const) {
      const state = await openSharedCardAction({ status: null, card: null }, form({ token }));
      expect(state).toEqual({ status, card: null });
      const out = html(<PublicCardView state={state} token={token} />);
      expect(out).toContain(ko.publicCard.blocked[status]);
      expect(out).not.toContain("김영수");
      expect(out).not.toContain("암로디핀");
    }
    expect(w.store.audit_logs?.filter((a) => a.action === "share_link.blocked").map((a) => a.target)).toEqual(["expired", "revoked"]);
    // 모양이 틀린 토큰·없는 토큰도 같은 방식으로 막는다
    expect(await openSharedCardAction({ status: null, card: null }, form({ token: "../etc" }))).toEqual({ status: "not_found", card: null });
    expect(await openSharedCardAction({ status: null, card: null }, form({ token: "A".repeat(43) }))).toEqual({ status: "not_found", card: null });
  });

  it("AC-F04-13 틀린 PIN 3회 → pin_fail_count 3, 감사 3건(되돌림 없음)", async () => {
    const w = world();
    const { link, token } = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "246810" });
    spy.repo = w.as("u-jieun");
    expect((await openSharedCardAction({ status: null, card: null }, form({ token }))).status).toBe("pin_required");
    for (const pin of ["000001", "000002", "000003"]) {
      expect(await openSharedCardAction({ status: null, card: null }, form({ token, pin }))).toEqual({ status: "pin_wrong", card: null });
    }
    expect(w.store.share_links?.find((l) => l.id === link.id)?.pin_fail_count).toBe(3);
    expect(w.store.audit_logs?.filter((a) => a.target === "pin_wrong")).toHaveLength(3);
    const ask = html(<PublicCardView state={{ status: "pin_wrong", card: null }} token={token} />);
    expect(ask).toContain(ko.publicCard.pinWrong);
    expect(ask).toContain('name="pin"');
  });

  it("AC-F04-4 PIN 5회 오답이면 locked_at이 설정되고 올바른 PIN으로도 열리지 않는다", async () => {
    const w = world();
    const { link, token } = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "246810" });
    const hash = hashShareToken(token);
    for (let i = 1; i <= 4; i += 1) expect((await w.jieun.resolveShareLink(hash, `00000${i}`)).status).toBe("pin_wrong");
    expect((await w.jieun.resolveShareLink(hash, "000005")).status).toBe("locked");
    expect(w.store.share_links?.find((l) => l.id === link.id)?.locked_at).not.toBeNull();
    expect(await w.jieun.resolveShareLink(hash, "246810")).toEqual({ status: "locked", card: null });
  });
});

describe("S3-2 폐기·잠금 해제(revoke/unlock_share_link)", () => {
  it("AC-F04-14 남이 만든 링크: 관리자 아닌 편집 가족은 폐기·해제 거부, 정보주체 본인은 폐기 가능(폐기한 사람 기록)·해제 거부, 생성자 해제는 잠금만 초기화", async () => {
    const w = world();
    const { link, token } = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "246810" });
    const hash = hashShareToken(token);
    for (let i = 1; i <= 5; i += 1) await w.jieun.resolveShareLink(hash, `00000${i}`);
    await expect(w.jihun.revokeShareLink(link.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(w.jihun.unlockShareLink(link.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(w.youngsoo.unlockShareLink(link.id)).rejects.toMatchObject({ code: "forbidden" });
    const before = { ...w.store.share_links?.[0] };
    await w.jieun.unlockShareLink(link.id);
    const after = w.store.share_links?.[0];
    expect([after?.locked_at, after?.pin_fail_count, after?.expires_at]).toEqual([null, 0, before.expires_at]);
    expect((await w.jieun.resolveShareLink(hash, "246810")).status).toBe("ok");
    await w.youngsoo.revokeShareLink(link.id);
    expect(w.store.share_links?.[0].revoked_at).not.toBeNull();
    expect(w.store.audit_logs?.filter((a) => a.action === "share_link.revoke")).toEqual([
      expect.objectContaining({ actor_user_id: "u-youngsoo", target: `share_link:${link.id}` }),
    ]);
  });

  it("공유 관리 목록은 생성자·정보주체 본인·관리자만 본다(관리자 아닌 다른 가족은 빈 목록)", async () => {
    const w = world();
    await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    expect(await w.jieun.listShareLinks(P)).toHaveLength(1);
    expect(await w.youngsoo.listShareLinks(P)).toHaveLength(1);
    expect(await w.jihun.listShareLinks(P)).toEqual([]);
    const [summary] = await w.jieun.listShareLinks(P);
    expect(summary).not.toHaveProperty("token_hash");
    expect(summary).not.toHaveProperty("pin_hash");
    expect(summary).not.toHaveProperty("card_snapshot");
  });

  it("AC-F04-20 폐기된 지 7일이 지나면 스냅샷이 파기되고 열람 시각·횟수 기록은 남는다", async () => {
    const w = world();
    const { link, token } = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    await w.jieun.resolveShareLink(hashShareToken(token), null);
    await w.jieun.revokeShareLink(link.id);
    w.clock.now = new Date(w.clock.now.getTime() + 7 * 86_400_000);
    const [summary] = await w.jieun.listShareLinks(P);
    const saved = w.store.share_links?.[0];
    expect(saved?.card_snapshot).toBeNull();
    expect(summary.snapshot_purged_at).not.toBeNull();
    expect(summary.view_count).toBe(1);
    expect(w.store.audit_logs?.filter((a) => a.action === "share_link.view")).toHaveLength(1);
  });
});

describe("S3-2 공유 관리 화면(SCR-09)", () => {
  it("AC-F04-19 공유 화면에 \"링크나 QR을 가진 사람은 누구나 볼 수 있음\" 경고가 보이고, 발급한 링크의 상태·열람 수가 보인다", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "246810" });
    for (let i = 1; i <= 5; i += 1) await w.jieun.resolveShareLink(hashShareToken(token), `00000${i}`);
    const selected = (await w.jieun.listProfiles()).find((p) => p.profile.id === P) as AccessibleProfile;
    const out = html(
      <ShareScreen selected={selected} meId="u-jieun" links={await w.jieun.listShareLinks(P)} now={w.clock.now}
        create={async () => ({ url: null, error: null })} revoke={noop} unlock={noop} ttlOptions={SHARE_TTL_HOURS} defaultTtl={DEFAULT_SHARE_TTL_HOURS} />,
    );
    expect(out).toContain("링크나 QR을 가진 사람은 누구나 볼 수 있음");
    expect(out).toContain(`data-state="locked"`);
    expect(out).toContain(ko.demo.share.unlock);
    expect(out).toContain(ko.demo.share.pinFails(5));
    expect(out).not.toContain(token);
  });

  it("S4-1 이월: 카드 A블록의 \"복용 중\"은 isTakingNow와 같은 판정(확인 29일 A, 30일 재확인)", () => {
    const med = (status_confirmed_at: string): Medication => ({
      id: "m1", profile_id: P, source_record_ids: [], source_kind: "document", drug_name_raw: "가상정", dose_per_time: 1, dose_unit: "정",
      times_per_day: 1, total_days: 90, instructions_raw: null, is_prn: false, course_start: "2026-11-01", expected_end_date: "2027-01-29",
      status: "active", status_confirmed_at,
    });
    const asOf = new Date("2026-12-30T03:00:00Z");
    expect(buildCard({ records: [], medications: [med("2026-12-01T09:00:00+09:00")], selfReports: [], symptoms: [] }, asOf).blocks.a.items).toHaveLength(1);
    expect(buildCard({ records: [], medications: [med("2026-11-30T09:00:00+09:00")], selfReports: [], symptoms: [] }, asOf).blocks.a_review.items[0].reason).toBe("reconfirm");
  });
});
