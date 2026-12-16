// S5-2 동의 철회·삭제 요청(F-11-R1·R3·R4·R5, AC-F11-1·3·5·6·8): 시연 저장소(DB 함수·트리거와 같은 규칙), 워커 ban_user, SCR-19 화면 부품.
// DB 쪽(RLS 계정 교차·동의 철회 트리거·request_deletion·TR-1)은 supabase/tests/18_deletion.test.sql이 본다.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConsentsScreen, DeletionScreen } from "@/components/demo/screens/privacy";
import { ko } from "@/lib/copy/ko";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import type { Repository } from "@/lib/data/repository";
import type { DemoStore } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { hashShareToken } from "@/lib/share/link";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runWorker, type WorkerBackend } from "@/lib/worker/run";

vi.mock("server-only", () => ({}));

const TODAY = "2026-12-16";
const NOW = new Date("2026-12-16T03:00:00Z"); // KST 12:00
const DAD = "p-youngsoo";
const ME = "p-jieun";
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const noop = async () => {};

/** 한 저장소를 여러 사용자가 나눠 쓴다(계정 교차: 정보주체 아버지, 편집 가족 지은·지훈, 무관 수진). */
function world() {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const store: DemoStore = r.store;
  store.audit_logs = [];
  const objects = createMemoryObjectStore();
  const now = () => NOW;
  const as = (actorUserId: string): Repository => createMemoryRepository(store, { now, objects, actorUserId });
  const backend = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects, now });
  return { store, objects, backend, youngsoo: as("u-youngsoo"), jieun: as("u-jieun"), jihun: as("u-jihun"), sujin: as("u-sujin") };
}

type World = ReturnType<typeof world>;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? "error";
  }
}

/** 가림 확인을 마친 서류 1장과 대기 중 추출 작업(S2-1 시험과 같은 모양). */
function addExtractingDocument(w: World, profileId: string) {
  const docId = `doc-${profileId}-s52`;
  const path = `${profileId}/${docId}/1.jpg`;
  w.store.documents.push({
    id: docId,
    profile_id: profileId,
    document_type: "prescription",
    document_type_source: "user",
    status: "extracting",
    issued_at: null,
    institution_name: null,
    identifier_masked: true,
    created_at: NOW.toISOString(),
  });
  (w.store.document_pages ??= []).push({
    id: `${docId}-p1`,
    document_id: docId,
    page_no: 1,
    storage_path: path,
    mask_regions: [],
    template_id: null,
    no_identifier_confirmed: true,
    sha256: "0".repeat(64),
    width_px: 10,
    height_px: 10,
    masked_at: NOW.toISOString(),
    hidden_at: null,
    created_at: NOW.toISOString(),
  });
  w.objects.objects.set(path, new Uint8Array([0xff, 0xd8, 0xff, 1]));
  (w.store.jobs ??= []).push({
    id: `job-${docId}`,
    kind: "extract",
    document_id: docId,
    page_no: null,
    status: "queued",
    attempts: 0,
    run_after: NOW.toISOString(),
    locked_until: null,
    last_error_code: null,
    created_at: NOW.toISOString(),
  });
  return { docId, pageId: `${docId}-p1` };
}

const audits = (w: World, action: string) => (w.store.audit_logs ?? []).filter((a) => a.action === action);

describe("S5-2 동의 상태·철회(F-11-R1·R5)", () => {
  it("F-11-R1 동의 3종의 상태·버전·동의 시각을 보이고, 철회하면 철회 시각이 남는다", async () => {
    const w = world();
    const before = await w.jieun.listMyConsents();
    expect(before.map((c) => c.type)).toEqual(["terms", "sensitive", "overseas_transfer"]);
    expect(before.every((c) => c.current?.version === "v1" && c.current.withdrawn_at === null)).toBe(true);
    await w.jieun.withdrawConsent("overseas_transfer");
    const after = await w.jieun.listMyConsents();
    expect(after.find((c) => c.type === "overseas_transfer")?.current?.withdrawn_at).toBe(NOW.toISOString());
    expect(await code(w.jieun.withdrawConsent("overseas_transfer"))).toBe("invalid");
    // 동의를 받은 적 없는 사람(수진)은 빈 상태, 남의 동의를 철회할 길이 없다(본인 프로필만)
    expect((await w.sujin.listMyConsents()).every((c) => c.current === null)).toBe(true);
    expect(await code(w.sujin.withdrawConsent("sensitive"))).toBe("invalid");
  });

  it("AC-F11-1 sensitive 철회 뒤 새 서류 업로드가 차단되고 신규 추출 호출이 0건", async () => {
    const w = world();
    const { docId, pageId } = addExtractingDocument(w, ME);
    expect(await w.jieun.canViewPage(pageId)).not.toBeNull();
    await w.jieun.withdrawConsent("sensitive");

    expect(await code(w.jieun.createUploadDocument(ME, "prescription"))).toBe("forbidden");
    const extractor = createFakeExtractor();
    await runWorker(w.backend, { extractor });
    expect(extractor.calls).toBe(0);
    expect((w.store.extractions ?? []).find((e) => e.document_id === docId)).toMatchObject({
      status: "failed",
      error_code: "precheck_no_sensitive_consent",
    });
    // F-11-R5: 서명 URL 발급도 멈춘다
    expect(await w.jieun.canViewPage(pageId)).toBeNull();
    // 다시 동의하면 업로드할 수 있다
    await w.jieun.grantSubjectConsent(ME, { sensitive: true, overseas_transfer: false });
    expect(await code(w.jieun.createUploadDocument(ME, "prescription"))).toBe("ok");
  });

  it("AC-F11-1 overseas_transfer만 철회하면 외부 추출 호출 0건(직접 입력으로), 공유 링크는 그대로(F-11-R5)", async () => {
    const w = world();
    addExtractingDocument(w, ME);
    const { token } = await w.jieun.createShareLink(ME, { ttlHours: 24, pin: null });
    await w.jieun.withdrawConsent("overseas_transfer");
    const extractor = createFakeExtractor();
    await runWorker(w.backend, { extractor });
    expect(extractor.calls).toBe(0);
    expect((await w.sujin.resolveShareLink(hashShareToken(token), null)).status).toBe("ok");
  });

  it("F-11-R5 sensitive 철회 즉시 그 프로필의 공유 링크와 대기 중 초대 토큰이 무효", async () => {
    const w = world();
    const { token } = await w.jieun.createShareLink(ME, { ttlHours: 24, pin: null });
    const inv = await w.jieun.createInvitation(ME, "view");
    expect((await w.sujin.getInvitation(inv.token)).status).toBe("ok");
    await w.jieun.withdrawConsent("sensitive");
    expect((await w.sujin.resolveShareLink(hashShareToken(token), null)).status).toBe("revoked");
    expect((await w.sujin.getInvitation(inv.token)).status).toBe("not_found");
    expect(audits(w, "share_link.revoke_auto")).toHaveLength(1);
  });

  it("AC-F11-5 동의 철회마다 audit_logs 1건(대상은 동의 종류만)", async () => {
    const w = world();
    await w.jieun.withdrawConsent("sensitive");
    await w.jieun.withdrawConsent("overseas_transfer");
    expect(audits(w, "consent.withdraw").map((a) => a.target)).toEqual(["consent:sensitive", "consent:overseas_transfer"]);
  });
});

describe("S5-2 프로필 삭제 요청(F-11-R4, AC-F11-6)", () => {
  it("AC-F11-6 삭제 요청한 프로필은 편집 권한이 있던 가족에게 기록 0건·서명 URL 거부·링크 차단", async () => {
    const w = world();
    const { pageId } = addExtractingDocument(w, DAD);
    const { token } = await w.jieun.createShareLink(DAD, { ttlHours: 24, pin: null });
    expect((await w.jieun.listRecords(DAD)).length).toBeGreaterThan(0);
    await w.jieun.saveNotificationPrefs(DAD, { dose: true, missed_dose: true, quiet_start: "22:00", quiet_end: "07:00" });

    // 편집 가족·무관 계정은 남의 프로필 삭제를 요청할 수 없다(정보주체 본인만)
    expect(await code(w.jieun.requestDeletion("profile", DAD))).toBe("forbidden");
    expect(await code(w.sujin.requestDeletion("profile", DAD))).toBe("forbidden");
    await w.youngsoo.requestDeletion("profile", DAD);
    await w.youngsoo.requestDeletion("profile", DAD); // 멱등

    expect(await code(w.jieun.listRecords(DAD))).toBe("not_found");
    expect(await w.jieun.canViewPage(pageId)).toBeNull();
    expect((await w.jieun.listProfiles()).map((p) => p.profile.id)).toEqual([ME]);
    expect((await w.sujin.resolveShareLink(hashShareToken(token), null)).status).toBe("revoked");
    expect(await code(w.jieun.createShareLink(DAD, { ttlHours: 24, pin: null }))).toBe("not_found");
    expect(w.store.share_links?.every((l) => l.profile_id !== DAD || l.card_snapshot === null)).toBe(true);
    expect((w.store.notification_prefs ?? []).filter((p) => p.profile_id === DAD && p.enabled)).toEqual([]);
    expect(audits(w, "deletion.request")).toHaveLength(1);
  });

  it("F-11-R4 진행 상태: 정보주체에게 접수 시각과 30일 뒤 완전 삭제 예정일, 가족에게는 보이지 않음", async () => {
    const w = world();
    await w.youngsoo.requestDeletion("profile", DAD);
    const [req, ...rest] = await w.youngsoo.listDeletionRequests();
    expect(rest).toEqual([]);
    // 프로필 삭제만 요청했으면 로그인 차단 상태는 없다(null)
    expect(req).toMatchObject({ profile_id: DAD, is_self: true, requested_at: NOW.toISOString(), purge_due_on: "2027-01-15", login_blocked: null });
    expect(await w.jieun.listDeletionRequests()).toEqual([]);
  });

  it("F-11 금지 사항: 삭제 요청 뒤 대기 중 추출은 LLM 호출 직전에 멈춘다", async () => {
    const w = world();
    addExtractingDocument(w, DAD);
    await w.youngsoo.requestDeletion("profile", DAD);
    const extractor = createFakeExtractor();
    await runWorker(w.backend, { extractor });
    expect(extractor.calls).toBe(0);
  });
});

describe("S5-2 계정 삭제 요청(F-11-R3, AC-F11-3·8)", () => {
  it("AC-F11-3·8 계정 삭제 요청 즉시 두 프로필 권한 revoke·링크 모두 폐기·조회 0건, ban_user 뒤 로그인 차단", async () => {
    const w = world();
    const { pageId } = addExtractingDocument(w, DAD);
    const dadLink = await w.jieun.createShareLink(DAD, { ttlHours: 24, pin: null });
    const myLink = await w.jieun.createShareLink(ME, { ttlHours: 6, pin: null });
    await w.jieun.addPushSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/jieun", p256dh: "k", auth: "a", user_agent_family: null });

    await w.jieun.requestDeletion("account");
    await w.jieun.requestDeletion("account"); // 멱등

    // AC-F11-3: 바로 접근하면 0건, 서명 URL 차단
    expect(await w.jieun.listProfiles()).toEqual([]);
    expect(await code(w.jieun.listRecords(DAD))).toBe("not_found");
    expect(await w.jieun.canViewPage(pageId)).toBeNull();
    // AC-F11-8: 권한 revoke, 그 사용자가 만든 링크 모두 폐기
    expect(w.store.profile_access.filter((a) => a.user_id === "u-jieun" && !a.revoked_at)).toEqual([]);
    for (const { token } of [dadLink, myLink]) {
      expect((await w.sujin.resolveShareLink(hashShareToken(token), null)).status).toBe("revoked");
    }
    expect((w.store.push_subscriptions ?? []).filter((s) => s.user_id === "u-jieun")).toEqual([]);
    expect(w.store.jobs?.filter((j) => j.kind === "ban_user")).toMatchObject([{ user_id: "u-jieun", status: "queued" }]);
    expect((await w.jieun.listDeletionRequests())[0]).toMatchObject({ profile_id: ME, login_blocked: false });

    // 워커가 ban_user를 처리하면 로그인 차단
    const logs = await runWorker(w.backend);
    expect(logs.map((l) => [l.kind, l.outcome])).toContainEqual(["ban_user", "banned"]);
    expect(w.store.users.find((u) => u.id === "u-jieun")?.banned_at).toBe(NOW.toISOString());
    expect((await w.jieun.listDeletionRequests())[0].login_blocked).toBe(true);

    // 남은 가족의 기록은 그대로(아버지 본인·지훈은 계속 봄)
    expect((await w.youngsoo.listRecords(DAD)).length).toBeGreaterThan(0);
    expect((await w.jihun.listProfiles()).map((p) => p.profile.id)).toContain(DAD);
  });

  it("AC-F11-5 계정 삭제 요청·권한 회수·링크 폐기 감사", async () => {
    const w = world();
    await w.jieun.createShareLink(DAD, { ttlHours: 24, pin: null });
    await w.jieun.requestDeletion("account");
    expect(audits(w, "deletion.request").map((a) => a.target)).toEqual(["scope:account"]);
    expect(audits(w, "profile_access.revoke").length).toBeGreaterThanOrEqual(2);
    expect(audits(w, "share_link.revoke_auto")).toHaveLength(1);
  });

  it("TR-1 마지막 관리자인 관리 프로필이 있으면 계정 삭제 전에 관리자 이전이 먼저(invalid, 아무것도 바뀌지 않음)", async () => {
    const w = world();
    w.store.profiles.push({ id: "p-managed", account_user_id: null, display_name: "가상관리", birth_date: "1940-01-01" });
    w.store.profile_access.push({ profile_id: "p-managed", user_id: "u-sujin", can_view: true, can_edit: true, is_manager: true, relation_label: null });
    expect(await code(w.sujin.requestDeletion("account"))).toBe("invalid");
    expect(w.store.profiles.find((p) => p.id === "p-sujin")?.deletion_requested_at).toBeUndefined();
    expect((w.store.jobs ?? []).some((j) => j.kind === "ban_user")).toBe(false);
  });
});

describe("S5-2 ban_user 워커(F-11-R3 ③)", () => {
  it("대상 사용자가 없는 ban_user 작업은 차단하지 않고 실패로 끝낸다", async () => {
    const w = world();
    let banned = 0;
    const backend: WorkerBackend = { ...w.backend, banUser: async () => void (banned += 1) };
    w.store.jobs = [
      { id: "job-bad", kind: "ban_user", document_id: null, page_no: null, user_id: null, status: "queued", attempts: 2, run_after: NOW.toISOString(), locked_until: null, last_error_code: null, created_at: NOW.toISOString() },
    ];
    const logs = await runWorker(backend);
    expect(logs.map((l) => l.outcome)).toEqual(["failed"]);
    expect(banned).toBe(0);
  });

  it("실제 워커는 워커 전용 클라이언트의 Auth Admin API로 ban_duration을 건다", async () => {
    const { BAN_DURATION, createSupabaseWorkerBackend } = await import("@/lib/worker/supabase-backend");
    const calls: unknown[][] = [];
    const client = { auth: { admin: { updateUserById: async (...args: unknown[]) => (calls.push(args), { error: null }) } } };
    await createSupabaseWorkerBackend(client as never).banUser("u-1");
    expect(calls).toEqual([["u-1", { ban_duration: BAN_DURATION }]]);
    const failing = { auth: { admin: { updateUserById: async () => ({ error: { message: "x" } }) } } };
    await expect(createSupabaseWorkerBackend(failing as never).banUser("u-1")).rejects.toThrow("worker_db_ban_user");
  });
});

describe("SCR-19 동의·삭제 화면(S5-2)", () => {
  it("동의 화면: 이용약관은 계정 삭제로 안내, 유효 동의는 철회 버튼, 철회한 동의는 다시 동의 버튼", async () => {
    const w = world();
    await w.jieun.withdrawConsent("overseas_transfer");
    const out = html(<ConsentsScreen consents={await w.jieun.listMyConsents()} notice={null} withdraw={noop} regrant={noop} />);
    const t = ko.demo.privacy;
    expect(out).toContain(t.toDeletion);
    expect(out).toContain(t.withdraw);
    expect(out).toContain(t.regrant);
    expect(out).toContain(ko.consent.effect.sensitive);
    expect(out).toContain("철회함");
  });

  it("삭제 화면: 진행 상태와 확인란(필수)이 있는 두 요청 양식", async () => {
    const w = world();
    await w.jieun.requestDeletion("account");
    const out = html(
      <DeletionScreen
        requests={await w.jieun.listDeletionRequests()}
        ownProfileId={null}
        notice={null}
        requestProfile={noop}
        requestAccount={noop}
      />,
    );
    const t = ko.demo.privacy;
    expect(out).toContain(t.purgeDue("2027-01-15"));
    expect(out).toContain(t.loginPending);
    expect(out).toContain(t.requestAccount);
    expect(out).not.toContain(t.requestProfile);
    expect(out).toMatch(/id="confirm-account" type="checkbox" required=""/);
  });
});
