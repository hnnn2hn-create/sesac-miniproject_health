// S5-1 신고와 즉시 숨김(F-13-R1~R3): 시연 저장소(report_issue와 같은 규칙), 페이지 URL 경로(앱 서버), 원본 뷰어 화면.
// DB 쪽(RLS 계정 교차·같은 트랜잭션 숨김·직접 쓰기 거부·열 목록)은 supabase/tests/16_report.test.sql이 본다.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageOverlay } from "@/components/demo/page-overlay";
import { RecordDetailScreen } from "@/components/demo/screens/records";
import { ko } from "@/lib/copy/ko";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import type { Repository } from "@/lib/data/repository";
import type { DemoStore } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";

// 페이지 URL Route Handler가 부르는 저장소를 시험용 메모리 저장소로 바꾼다.
const spy = vi.hoisted(() => ({ repo: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({
    claims: { sub: "test-user" },
    supabase: { rpc: async (_name: string, args: { p_page_id: string }) => ({
      data: await (spy.repo as Repository).canViewPage(args.p_page_id), error: null,
    }) },
  }),
}));
vi.mock("@/lib/server/signed-url", () => ({
  createPageSignedUrl: async () => "https://storage.example.test/signed",
  SIGNED_URL_TTL_SECONDS: 30,
}));
const { GET: pageUrl } = await import("@/app/api/pages/[id]/url/route");

const TODAY = "2026-12-11";
const NOW = () => new Date("2026-12-11T03:00:00Z");
const DOC = "doc-rx-internal";
const PAGE = "pg-rx-1";
const PAGE2 = "pg-rx-2";
const P = "p-youngsoo";

/** 한 저장소를 여러 사용자가 나눠 쓴다(계정 교차). 영수(본인·is_manager), 지은(가족·편집, is_manager로 바꿈), 지훈(가족·보기만), 무관. */
function world() {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const jihun = seed.family.find((f) => f.member === "jihun");
  if (jihun) jihun.preset = "view";
  seed.dose_checks = seed.dose_checks.filter((d) => d.checked_by !== "jihun");
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const store = r.store;
  const jieun = store.profile_access.find((a) => a.profile_id === P && a.user_id === "u-jieun");
  if (jieun) jieun.is_manager = true;
  // 사용자별 저장소는 얕은 복사본이라 배열을 미리 만들어 둔다(모두 같은 배열에 쓴다).
  store.issue_reports = [];
  store.audit_logs = [];
  store.ops_alerts = [];
  store.document_pages = [PAGE, PAGE2].map((id, i) => ({
    id,
    document_id: DOC,
    page_no: i + 1,
    storage_path: `${P}/${DOC}/${i + 1}.jpg`,
    mask_regions: [],
    template_id: null,
    no_identifier_confirmed: true,
    sha256: "0".repeat(64),
    width_px: 10,
    height_px: 10,
    masked_at: NOW().toISOString(),
    hidden_at: null,
    created_at: NOW().toISOString(),
  }));
  const objects = createMemoryObjectStore();
  for (const p of store.document_pages) objects.objects.set(p.storage_path, new Uint8Array([0xff, 0xd8]));
  const as = (userId: string): Repository =>
    createMemoryRepository({ ...store, current_user_id: userId } as DemoStore, { now: NOW, objects });
  return { store, as, youngsoo: as("u-youngsoo"), jieun: as("u-jieun"), jihun: as("u-jihun"), stranger: as("u-stranger") };
}

const html = (el: React.ReactElement) => renderToStaticMarkup(el);


describe("S5-1 신고와 즉시 숨김(report_issue)", () => {
  it("AC-F13-1(0a) 보기 전용 가족의 masking_miss 신고 즉시 숨김: is_manager·본인 포함 누구에게도 페이지 경로 없음", async () => {
    const w = world();
    expect(await w.jihun.canViewPage(PAGE)).toBe(`${P}/${DOC}/1.jpg`);
    await w.jihun.reportIssue(PAGE, "masking_miss");
    expect(w.store.document_pages?.find((p) => p.id === PAGE)?.hidden_at).toBe(NOW().toISOString());
    for (const repo of [w.jihun, w.jieun, w.youngsoo, w.stranger]) expect(await repo.canViewPage(PAGE)).toBeNull();
    // 신고하지 않은 2쪽은 그대로 보인다.
    expect(await w.jihun.canViewPage(PAGE2)).toBe(`${P}/${DOC}/2.jpg`);
  });

  it("AC-F13-1(0a) 앱 서버 경로(/api/pages/[id]/url)도 숨긴 페이지는 is_manager에게까지 404", async () => {
    const w = world();
    const call = async (repo: Repository, id: string) => {
      spy.repo = repo;
      return pageUrl(new Request(`http://local/api/pages/${id}/url`), { params: Promise.resolve({ id }) });
    };
    expect((await call(w.jieun, PAGE)).status).toBe(200);
    await w.jihun.reportIssue(PAGE, "masking_miss");
    for (const repo of [w.jieun, w.youngsoo, w.jihun]) expect((await call(repo, PAGE)).status).toBe(404);
    expect((await call(w.jieun, PAGE2)).status).toBe(200);
  });

  it("AC-F13-1 숨긴 페이지는 기록 상세의 원본 목록에서도 빠진다", async () => {
    const w = world();
    const before = await w.jieun.getRecord("rec-rx-internal");
    expect(before.pages.map((p) => p.id)).toEqual([PAGE, PAGE2]);
    await w.jieun.reportIssue(PAGE, "masking_miss");
    const after = await w.youngsoo.getRecord("rec-rx-internal");
    expect(after.pages.map((p) => p.id)).toEqual([PAGE2]);
  });

  it("AC-F13-2 신고 1건이면 issue_reports·audit_logs 각 1건, 식별자·건강정보 값 필드 0건", async () => {
    const w = world();
    await w.jihun.reportIssue(PAGE, "masking_miss");
    expect(w.store.issue_reports).toHaveLength(1);
    const report = w.store.issue_reports![0];
    expect(Object.keys(report).sort()).toEqual(["created_at", "document_id", "id", "kind", "page_no", "reported_by", "resolved_at"]);
    expect(report).toMatchObject({ document_id: DOC, page_no: 1, kind: "masking_miss", reported_by: "u-jihun", resolved_at: null });
    const audits = w.store.audit_logs!.filter((a) => a.action === "issue_reported");
    expect(audits).toHaveLength(1);
    expect(audits[0].target).toBe(`issue_report:${report.id}`);
    // 서류의 기관명·약 이름·사람 이름 같은 값이 신고·감사·운영자 경보 어디에도 없다.
    const saved = JSON.stringify([w.store.issue_reports, audits, w.store.ops_alerts]);
    for (const value of ["가상내과의원", "암로디핀", "김영수", "1953"]) expect(saved).not.toContain(value);
    expect(w.store.ops_alerts).toEqual([{ id: `alert-${report.id}`, kind: "issue_reported", document_id: DOC, created_at: NOW().toISOString() }]);
  });

  it("F-13-R1 extraction_error 신고는 기록만 남기고 페이지를 숨기지 않는다", async () => {
    const w = world();
    await w.jieun.reportIssue(PAGE2, "extraction_error");
    expect(w.store.issue_reports?.[0]).toMatchObject({ kind: "extraction_error", page_no: 2 });
    expect(await w.jihun.canViewPage(PAGE2)).toBe(`${P}/${DOC}/2.jpg`);
  });

  it("NFR-03 무관 계정은 신고할 수 없고(not_found) 페이지도 숨겨지지 않는다", async () => {
    const w = world();
    await expect(w.stranger.reportIssue(PAGE, "masking_miss")).rejects.toMatchObject({ code: "not_found" });
    await expect(w.jihun.reportIssue("no-such-page", "masking_miss")).rejects.toMatchObject({ code: "not_found" });
    await expect(w.jihun.reportIssue(PAGE, "other" as never)).rejects.toMatchObject({ code: "invalid" });
    expect(w.store.issue_reports).toHaveLength(0);
    expect(await w.jieun.canViewPage(PAGE)).not.toBeNull();
  });
});

describe("S5-1 원본 뷰어 신고 버튼(SCR-07, F-13-R1)", () => {
  it("AC-F13-1 원본 창에 '개인정보가 보여요'·'값이 틀려요' 버튼이 있다(보기 전용도 누를 수 있음)", () => {
    const out = html(<PageOverlay page={{ id: PAGE, page_no: 1 }} pageNo={1} onClose={() => {}} report={async () => "reported"} />);
    expect(out).toContain('data-testid="report-issue"');
    expect(out).toContain(ko.demo.record.reportPrivacy);
    expect(out).toContain(ko.demo.record.reportValue);
    expect(out).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${ko.demo.record.reportPrivacy}`));
    // 신고 동작이 없는 곳(확인 화면 등)에는 버튼을 두지 않는다.
    expect(html(<PageOverlay page={{ id: PAGE, page_no: 1 }} pageNo={1} onClose={() => {}} />)).not.toContain(ko.demo.record.reportPrivacy);
  });

  it("기록 상세는 '준비 중' 신고 버튼 대신 원본 창에서 신고하라고 안내한다", async () => {
    const w = world();
    const detail = await w.jihun.getRecord("rec-rx-internal");
    const out = html(<RecordDetailScreen detail={detail} report={async () => "reported"} />);
    expect(out).toContain(ko.demo.record.reportWhere);
    expect(out).toContain(`data-page-id="${PAGE}"`);
    expect(out).not.toContain(`${ko.demo.record.reportPrivacy} · ${ko.demo.soon}`);
  });
});
