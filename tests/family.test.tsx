// S4-4 가족 초대·권한(F-07-R1·R2·R4·R5·R9, AC-F07-1·3·4·5·15): 시연 저장소(DB 함수·정책과 같은 규칙)와 SCR-17·18 화면 부품.
// DB 쪽(RLS 계정 교차·TR-2 트리거·함수)은 supabase/tests/16_invitations.test.sql이 본다.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FamilyScreen } from "@/components/demo/screens/people";
import { SubjectConsentForm } from "@/components/demo/subject-consent-form";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import type { Repository } from "@/lib/data/repository";
import type { DemoStore } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { hashShareToken, isSharePath, isTokenShaped } from "@/lib/share/link";

const TODAY = "2026-12-11";
const P = "p-youngsoo";
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const noop = async () => {};

/** 한 저장소를 여러 사용자가 나눠 쓴다(계정 교차). */
function world() {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const store = r.store;
  store.share_links = [];
  store.audit_logs = [];
  store.invitations = [];
  store.consents = [];
  store.consent_requests = [];
  const clock = { now: new Date("2026-12-11T03:00:00Z") };
  const as = (userId: string): Repository =>
    createMemoryRepository({ ...store, current_user_id: userId } as DemoStore, { now: () => clock.now });
  return { store, clock, youngsoo: as("u-youngsoo"), jieun: as("u-jieun"), jihun: as("u-jihun"), sujin: as("u-sujin") };
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
}

describe("S4-4 초대 만들기와 수락(F-07-R1·R2)", () => {
  it("F-07-R1 관리자만 초대를 만들고, 토큰은 해시만 저장하며 72시간 뒤 만료", async () => {
    const w = world();
    expect(await code(w.jieun.createInvitation(P, "view"))).toBe("forbidden");
    const { invitation, token } = await w.youngsoo.createInvitation(P, "view_edit");
    expect(isTokenShaped(token)).toBe(true);
    expect(w.store.invitations?.[0].token_hash).toBe(hashShareToken(token));
    expect(JSON.stringify(w.store)).not.toContain(token);
    expect(Date.parse(invitation.expires_at) - Date.parse(invitation.created_at)).toBe(72 * 3_600_000);
    expect(await w.youngsoo.listInvitations(P)).toHaveLength(1);
    expect(await w.jieun.listInvitations(P)).toEqual([]);
  });

  it("SCR-18 초대한 사람 이름·프리셋·정보주체 동의 상태를 보이고, 수락하면 보기+편집 권한이 생긴다", async () => {
    const w = world();
    const { token } = await w.youngsoo.createInvitation(P, "view_edit");
    const view = await w.sujin.getInvitation(token);
    expect(view).toMatchObject({ status: "ok", inviter_name: "김영수", profile_display_name: "김영수", preset: "view_edit" });
    expect(view.subject_consent).toEqual({ sensitive: false, overseas_transfer: false });
    expect(await code(w.sujin.getProfile(P))).toBe("not_found");

    expect(await w.sujin.acceptInvitation(token)).toBe(P);
    expect((await w.sujin.getProfile(P)).can_edit).toBe(true);
    const members = await w.youngsoo.listProfileMembers(P);
    expect(members.find((m) => m.user_id === "u-sujin")).toMatchObject({ can_edit: true, is_manager: false });
    // F-07-R1 1회만 수락
    expect(await code(w.jihun.acceptInvitation(token))).toBe("invalid");
    expect((await w.jihun.getInvitation(token)).status).toBe("accepted");
    expect(await w.youngsoo.listInvitations(P)).toEqual([]);
  });

  it("정보주체 본인·이미 가족인 사람·없는 토큰은 수락 거부", async () => {
    const w = world();
    const { token } = await w.youngsoo.createInvitation(P, "view");
    expect(await code(w.youngsoo.acceptInvitation(token))).toBe("invalid");
    expect(await code(w.jieun.acceptInvitation(token))).toBe("invalid");
    expect(await code(w.sujin.acceptInvitation("x".repeat(43)))).toBe("not_found");
    expect((await w.sujin.getInvitation("없는토큰")).status).toBe("not_found");
  });

  it("AC-F07-1 72시간이 지난 초대는 거부되고 profile_access가 생기지 않는다", async () => {
    const w = world();
    const { token } = await w.youngsoo.createInvitation(P, "view_edit");
    w.clock.now = new Date(w.clock.now.getTime() + 72 * 3_600_000 + 60_000);
    expect((await w.sujin.getInvitation(token)).status).toBe("expired");
    expect(await code(w.sujin.acceptInvitation(token))).toBe("invalid");
    expect(w.store.profile_access.some((a) => a.user_id === "u-sujin" && a.profile_id === P)).toBe(false);
  });

  it("관리자가 대기 중 초대를 지우면 그 링크로 수락할 수 없다", async () => {
    const w = world();
    const { invitation, token } = await w.youngsoo.createInvitation(P, "view");
    expect(await code(w.jieun.cancelInvitation(invitation.id))).toBe("not_found");
    await w.youngsoo.cancelInvitation(invitation.id);
    expect(await code(w.sujin.acceptInvitation(token))).toBe("not_found");
  });
});

describe("S4-4 권한 바꾸기·거두기(F-07-R4·R5, TR-1·TR-2)", () => {
  it("AC-F07-3 공유 링크 2개를 만든 사용자의 권한을 거두면 두 링크가 폐기되고 감사 2건", async () => {
    const w = world();
    const l1 = await w.jieun.createShareLink(P, { ttlHours: 24, pin: null });
    const l2 = await w.jieun.createShareLink(P, { ttlHours: 6, pin: "123456" });
    const other = await w.jihun.createShareLink(P, { ttlHours: 24, pin: null });
    expect(await code(w.jihun.revokeMember(P, "u-jieun"))).toBe("forbidden");
    await w.youngsoo.revokeMember(P, "u-jieun");
    const links = w.store.share_links ?? [];
    for (const id of [l1.link.id, l2.link.id]) expect(links.find((l) => l.id === id)?.revoked_at).not.toBeNull();
    expect(links.find((l) => l.id === other.link.id)?.revoked_at).toBeNull();
    expect(w.store.audit_logs?.filter((a) => a.action === "share_link.revoke_auto")).toHaveLength(2);
    expect(await code(w.jieun.getProfile(P))).toBe("not_found");
    // S3-2 이월: 권한을 잃은 생성자는 자기 링크를 보거나 잠금을 풀 수 없다
    expect(await w.jieun.listShareLinks(P)).toEqual([]);
    expect(await code(w.jieun.unlockShareLink(l2.link.id))).toBe("forbidden");
  });

  it("F-07-R2 보기+편집 → 보기로 낮추면 편집 불가, 그 사람이 만든 링크도 폐기(TR-2)", async () => {
    const w = world();
    const l = await w.jihun.createShareLink(P, { ttlHours: 24, pin: null });
    await w.youngsoo.setMemberPreset(P, "u-jihun", "view");
    expect((await w.jihun.getProfile(P)).can_edit).toBe(false);
    expect(w.store.share_links?.find((x) => x.id === l.link.id)?.revoked_at).not.toBeNull();
    expect(await w.jihun.listShareLinks(P)).toEqual([]);
  });

  it("AC-F07-4 관리자가 1명인 프로필에서 그 관리자를 거두면 거부", async () => {
    const w = world();
    expect(await code(w.youngsoo.revokeMember(P, "u-youngsoo"))).toBe("invalid");
    expect((await w.youngsoo.getProfile(P)).can_edit).toBe(true);
  });

  it("F-07-R6 공동 관리자는 정보주체 본인의 권한을 낮추거나 거두지 못한다(보안 검토)", async () => {
    const w = world();
    const jieun = w.store.profile_access.find((a) => a.profile_id === P && a.user_id === "u-jieun")!;
    jieun.is_manager = true;
    expect(await code(w.jieun.revokeMember(P, "u-youngsoo"))).toBe("forbidden");
    expect(await code(w.jieun.setMemberPreset(P, "u-youngsoo", "view"))).toBe("forbidden");
    const subject = w.store.profile_access.find((a) => a.profile_id === P && a.user_id === "u-youngsoo")!;
    expect(subject.revoked_at ?? null).toBeNull();
    expect(subject.is_manager).toBe(true);
    // 공동 관리자도 다른 가족은 바꾸고, 정보주체는 공동 관리자를 거둘 수 있다
    await w.jieun.setMemberPreset(P, "u-jihun", "view");
    await w.youngsoo.revokeMember(P, "u-jieun");
    expect(await code(w.jieun.getProfile(P))).toBe("not_found");
  });

  it("AC-F07-5 보기 프리셋 사용자의 기록 수정은 거부", async () => {
    const w = world();
    await w.youngsoo.setMemberPreset(P, "u-jieun", "view");
    const symptoms = await w.jieun.listSymptoms(P);
    expect(await code(w.jieun.addSymptom(P, { body_part: "머리", severity: 3, started_on: TODAY, note: "", include_in_card: true }))).toBe("forbidden");
    if (symptoms[0]) expect(await code(w.jieun.setSymptomInCard(symptoms[0].id, false))).toBe("forbidden");
  });

  it("거둔 사람도 새 초대로 다시 수락하면 권한 행을 살린다", async () => {
    const w = world();
    await w.youngsoo.revokeMember(P, "u-jieun");
    const { token } = await w.youngsoo.createInvitation(P, "view");
    await w.jieun.acceptInvitation(token);
    expect((await w.jieun.getProfile(P)).can_edit).toBe(false);
    expect(w.store.profile_access.filter((a) => a.user_id === "u-jieun" && a.profile_id === P)).toHaveLength(1);
  });
});

describe("S4-4 정보주체 본인 동의(F-07-R9, AC-F07-15)", () => {
  it("AC-F07-15 편집자의 동의 요청을 정보주체가 처리하면 consents의 granted_by_user_id가 아버지", async () => {
    const w = world();
    expect(await code(w.youngsoo.requestSubjectConsent(P))).toBe("invalid");
    await w.jieun.requestSubjectConsent(P);
    await w.jieun.requestSubjectConsent(P);
    expect(await w.jieun.listMyConsentRequests()).toEqual([]);
    const [req, ...rest] = await w.youngsoo.listMyConsentRequests();
    expect(rest).toEqual([]);
    expect(req).toMatchObject({ requested_by_name: "김지은", types: ["sensitive", "overseas_transfer"] });
    expect(await code(w.jieun.resolveConsentRequest(req.id, { sensitive: true, overseas_transfer: true }))).toBe("forbidden");
    expect(await code(w.youngsoo.resolveConsentRequest(req.id, { sensitive: false, overseas_transfer: true }))).toBe("invalid");
    expect(await w.youngsoo.resolveConsentRequest(req.id, { sensitive: true, overseas_transfer: true })).toBe("granted");
    expect(new Set(w.store.consents?.map((c) => c.granted_by_user_id))).toEqual(new Set(["u-youngsoo"]));
    expect(await w.jieun.getSubjectConsent(P)).toEqual({ sensitive: true, overseas_transfer: true });
    expect(await code(w.youngsoo.resolveConsentRequest(req.id, { sensitive: true, overseas_transfer: true }))).toBe("invalid");
  });

  it("동의 요청 거절은 동의 행을 만들지 않는다", async () => {
    const w = world();
    await w.jieun.requestSubjectConsent(P);
    const [req] = await w.youngsoo.listMyConsentRequests();
    expect(await w.youngsoo.resolveConsentRequest(req.id, { sensitive: false, overseas_transfer: false })).toBe("declined");
    expect(w.store.consents).toEqual([]);
  });

  it("F-07-R9 정보주체 본인만 가족·권한 화면에서 직접 동의", async () => {
    const w = world();
    expect(await code(w.jieun.grantSubjectConsent(P, { sensitive: true, overseas_transfer: false }))).toBe("forbidden");
    await w.youngsoo.grantSubjectConsent(P, { sensitive: true, overseas_transfer: false });
    expect(await w.sujin.getInvitation((await w.youngsoo.createInvitation(P, "view")).token)).toMatchObject({
      subject_consent: { sensitive: true, overseas_transfer: false },
    });
  });

  it("AC-F07-15 동의 칸: sensitive·overseas_transfer가 따로 보이고 sensitive 전에는 진행 버튼이 꺼져 있다", () => {
    const t = ko.demo.subjectConsent;
    const off = html(<SubjectConsentForm action={noop} current={{ sensitive: false, overseas_transfer: false }} declinable />);
    expect(off).toContain(t.sensitive);
    expect(off).toContain(t.overseas);
    expect(off.match(/name="sensitive"/g)).toHaveLength(1);
    expect(off.match(/name="overseas_transfer"/g)).toHaveLength(1);
    expect(off).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${t.submit}</button>`));
    expect(off).toContain(t.decline);
    const on = html(<SubjectConsentForm action={noop} current={{ sensitive: true, overseas_transfer: false }} />);
    expect(on).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${t.submit}</button>`));
  });
});

describe("S4-4 SCR-17 화면과 초대 주소", () => {
  const actions = {
    createInvitation: async () => ({ url: null, error: null }),
    cancelInvitation: noop,
    setPreset: noop,
    revoke: noop,
    grantConsent: noop,
    requestConsent: noop,
    resolveRequest: noop,
  };

  it("관리자에게는 초대 만들기·프리셋 바꾸기·권한 거두기, 가족에게는 관리자 안내와 동의 요청 버튼", async () => {
    const w = world();
    await w.youngsoo.createInvitation(P, "view");
    const t = ko.demo.family;
    const asManager = html(
      <FamilyScreen
        selected={await w.youngsoo.getProfile(P)}
        members={await w.youngsoo.listProfileMembers(P)}
        userId="u-youngsoo"
        isManager
        invitations={await w.youngsoo.listInvitations(P)}
        consent={await w.youngsoo.getSubjectConsent(P)}
        requests={[]}
        notice={null}
        now={w.clock.now.toISOString()}
        actions={actions}
      />,
    );
    expect(asManager).toContain(t.invite);
    expect(asManager).toContain(t.toView);
    expect(asManager).toContain(t.revoke);
    expect(asManager).toContain(t.pendingTitle);
    expect(asManager).toContain(ko.demo.subjectConsent.sensitive);
    const asFamily = html(
      <FamilyScreen
        selected={await w.jieun.getProfile(P)}
        members={await w.jieun.listProfileMembers(P)}
        userId="u-jieun"
        isManager={false}
        invitations={[]}
        consent={await w.jieun.getSubjectConsent(P)}
        requests={[]}
        notice={null}
        now={w.clock.now.toISOString()}
        actions={actions}
      />,
    );
    expect(asFamily).toContain(t.onlyManager);
    expect(asFamily).toContain(t.requestConsent);
    expect(asFamily).not.toContain(t.revoke);
  });

  it("초대 주소(/invite/)에도 공유 링크와 같은 응답 헤더를 붙인다", () => {
    expect(isSharePath("/invite/abc")).toBe(true);
    expect(isSharePath("/family")).toBe(false);
  });
});
