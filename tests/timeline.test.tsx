// S2-3 진료과별 타임라인(PRD F-03, DEP-5): 필터·묶음 순수 함수, 화면, 메모리 저장소 권한·진료과 지정.
// DB 쪽(RLS 계정 교차, set_record_department)은 supabase/tests/12_timeline.test.sql, 성능(AC-F03-4)은 tests/db/timeline-perf.test.tsx.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TimelineScreen } from "@/components/demo/screens/records";
import { DataAccessError } from "@/lib/data/repository";
import { createMemoryRepository } from "@/lib/data/memory";
import type { HealthDocument, HealthRecord } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { DEPARTMENTS } from "@/lib/records/departments";
import {
  buildTimeline,
  departmentOptions,
  EMPTY_FILTER,
  filterPendingDocuments,
  filterRecords,
  groupTimeline,
  institutionOptions,
  isAssignableDepartment,
  parseTimelineFilter,
  type TimelineFilter,
  timelineQuery,
  UNCLASSIFIED,
} from "@/lib/records/timeline";

const rec = (id: string, occurred_on: string, department_code: string | null, extra: Partial<HealthRecord> = {}): HealthRecord => ({
  id,
  profile_id: "p",
  record_type: "prescription",
  occurred_on,
  institution_name: "가상의원",
  title: `처방 ${id}`,
  department_code,
  department_raw: null,
  department_source: department_code ? "document" : null,
  user_confirmed: true,
  source_document_id: "d",
  ...extra,
});

const doc = (id: string, status: HealthDocument["status"], issued_at: string | null, institution_name: string | null = "가상의원"): HealthDocument => ({
  id,
  profile_id: "p",
  document_type: "prescription",
  status,
  issued_at,
  institution_name,
});

const RECORDS = [
  rec("im", "2026-11-05", "IM"),
  rec("card", "2026-11-04", "IM-CARD"),
  rec("gi", "2026-11-03", "IM-GI"),
  rec("os", "2026-11-02", "OS", { institution_name: "가상정형외과의원" }),
  rec("none", "2026-11-01", null),
];
const ids = (rs: HealthRecord[]) => rs.map((r) => r.id);
const f = (patch: Partial<TimelineFilter>): TimelineFilter => ({ ...EMPTY_FILTER, ...patch });

describe("타임라인 필터(F-03-R1, DEP-5)", () => {
  it("AC-F03-1 순환기내과 필터는 IM-CARD만(다른 진료과·내과 다른 분과 0건)", () => {
    expect(ids(filterRecords(RECORDS, f({ dept: "IM-CARD" })))).toEqual(["card"]);
  });

  it("AC-F03-1 내과 필터는 IM과 내과 세부 분과 전부", () => {
    expect(ids(filterRecords(RECORDS, f({ dept: "IM" })))).toEqual(["im", "card", "gi"]);
  });

  it("미분류 필터는 진료과 없는 기록만, 다른 1단계 진료과는 그 코드만", () => {
    expect(ids(filterRecords(RECORDS, f({ dept: UNCLASSIFIED })))).toEqual(["none"]);
    expect(ids(filterRecords(RECORDS, f({ dept: "OS" })))).toEqual(["os"]);
  });

  it("기관은 완전 일치, 기간은 시작일·종료일 포함", () => {
    expect(ids(filterRecords(RECORDS, f({ institution: "가상정형외과의원" })))).toEqual(["os"]);
    expect(ids(filterRecords(RECORDS, f({ from: "2026-11-02", to: "2026-11-04" })))).toEqual(["card", "gi", "os"]);
    expect(ids(filterRecords(RECORDS, f({ from: "2026-11-05" })))).toEqual(["im"]);
    expect(ids(filterRecords(RECORDS, f({ dept: "IM", to: "2026-11-04" })))).toEqual(["card", "gi"]);
  });

  it("주소 매개변수 해석: 모르는 코드·날짜 형식이 아니면 그 조건은 버림", () => {
    expect(parseTimelineFilter({ dept: "IM-CARD", inst: " 가상의원 ", from: "2026-11-01", to: "2026-13-01" })).toEqual({
      dept: "IM-CARD",
      institution: "가상의원",
      from: "2026-11-01",
      to: null,
    });
    expect(parseTimelineFilter({ dept: "XX" }).dept).toBeNull();
    expect(parseTimelineFilter({ dept: UNCLASSIFIED }).dept).toBe(UNCLASSIFIED);
    expect(parseTimelineFilter({ dept: ["OS", "IM"] }).dept).toBe("OS");
    expect(timelineQuery(f({ dept: "IM", institution: "가상 의원" }))).toBe("?dept=IM&inst=%EA%B0%80%EC%83%81+%EC%9D%98%EC%9B%90");
    expect(timelineQuery(EMPTY_FILTER)).toBe("");
  });

  it("진료과 선택지는 2단계: 내과 바로 밑에 세부 분과 9개", () => {
    const opts = departmentOptions();
    const im = opts.findIndex((o) => o.code === "IM");
    const subs = opts.slice(im + 1, im + 10);
    expect(subs.every((o) => o.level === 2 && o.code.startsWith("IM-"))).toBe(true);
    expect(opts[im + 10].level).toBe(1);
    expect(opts.filter((o) => o.level === 2)).toHaveLength(9);
  });

  it("기관 선택지는 기록·확인 대기 서류의 기관, 가나다순, 중복 없음", () => {
    expect(institutionOptions(RECORDS, [doc("d1", "needs_review", null, "가나병원")])).toEqual(["가나병원", "가상의원", "가상정형외과의원"]);
  });

  it("DB 기준표 코드(private.active_department_codes)와 앱 기준표 사용 중 코드가 같다", () => {
    const sql = readFileSync("supabase/migrations/20261218120000_s2_3_timeline.sql", "utf8");
    const body = sql.match(/active_department_codes\(\)[\s\S]*?array\[([^\]]*)\]/)?.[1] ?? "";
    const dbCodes = [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    const appCodes = DEPARTMENTS.filter((d) => d.active).map((d) => d.code).sort();
    expect(dbCodes.length).toBeGreaterThan(0);
    expect(dbCodes).toEqual(appCodes);
  });

  it("진료과 지정 입력은 기준표의 사용 중 코드만", () => {
    expect(isAssignableDepartment("IM-CARD")).toBe(true);
    expect(isAssignableDepartment("ZZ")).toBe(false);
    expect(isAssignableDepartment(null)).toBe(false);
  });
});

describe("타임라인 묶음·미확인(F-03-R4)", () => {
  it("최근 날짜 먼저 날짜별로 묶고, 날짜 모르는 확인 대기 서류는 맨 위", () => {
    const groups = groupTimeline(
      [rec("a", "2026-11-01", "IM"), rec("b", "2026-11-03", "OS"), rec("c", "2026-11-03", null)],
      [doc("d1", "needs_review", "2026-11-03"), doc("d2", "manual", null)],
    );
    expect(groups.map((g) => g.date)).toEqual([null, "2026-11-03", "2026-11-01"]);
    expect(groups[1].entries.map((e) => (e.kind === "record" ? e.record.id : e.document.id))).toEqual(["d1", "b", "c"]);
  });

  it("진료과 필터를 고르면 확인 대기 서류는 보이지 않음(진료과가 아직 없음)", () => {
    const pending = [doc("d1", "needs_review", "2026-11-03")];
    expect(filterPendingDocuments(pending, f({ dept: "IM" }))).toEqual([]);
    expect(filterPendingDocuments(pending, f({ from: "2026-11-04" }))).toEqual([]);
    expect(filterPendingDocuments(pending, EMPTY_FILTER)).toHaveLength(1);
  });
});

function storeOf(seed: SeedInput) {
  const r = buildStore(seed, "2026-12-15");
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.store;
}

function setup(userKey = "jieun") {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  seed.current_user = userKey;
  const store = storeOf(seed);
  return { store, repo: createMemoryRepository(store) };
}

const render = async (repo: ReturnType<typeof setup>["repo"], filter: TimelineFilter, canEdit = true) => {
  const selected = { ...(await repo.getProfile("p-youngsoo")), can_edit: canEdit };
  const data = await repo.listTimeline("p-youngsoo");
  const v = buildTimeline(data, filter);
  return renderToStaticMarkup(
    <TimelineScreen
      selected={selected}
      filter={filter}
      groups={v.groups}
      departments={v.departments}
      institutions={v.institutions}
      total={v.total}
      assign={canEdit ? async () => {} : undefined}
    />,
  );
};

describe("타임라인 화면(SCR-06)과 저장소", () => {
  it("AC-F03-2 미확인 기록·확인 대기 서류에 미확인 배지", async () => {
    const { store, repo } = setup();
    store.documents.push({ ...doc("doc-wait", "needs_review", "2026-12-14", "가상서울병원"), profile_id: "p-youngsoo" });
    const out = await render(repo, EMPTY_FILTER);
    const item = out.match(/<li[^>]*data-record-id="rec-rx-unconfirmed"[\s\S]*?<\/li>/)?.[0] ?? "";
    expect(item).toContain('data-testid="unconfirmed-badge"');
    const confirmed = out.match(/<li[^>]*data-record-id="rec-rx-internal"[\s\S]*?<\/li>/)?.[0] ?? "";
    expect(confirmed).not.toContain('data-testid="unconfirmed-badge"');
    expect(out).toMatch(/data-testid="timeline-pending"[^>]*>[\s\S]*?unconfirmed-badge/);
    expect(out).toContain('href="/documents/doc-wait/review"');
  });

  it("AC-F03-1 화면: 순환기내과 필터에 다른 진료과 기록 0건, 내과 필터에 심장내과(IM-CARD) 포함", async () => {
    const { repo } = setup();
    const card = await render(repo, f({ dept: "IM-CARD" }));
    expect(card).toContain('data-record-id="rec-rx-cardio"');
    expect(card).not.toContain('data-record-id="rec-rx-internal"');
    expect(card).not.toContain('data-record-id="rec-rx-ortho"');
    const im = await render(repo, f({ dept: "IM" }));
    expect(im).toContain('data-record-id="rec-rx-cardio"');
    expect(im).toContain('data-record-id="rec-rx-internal"');
    expect(im).not.toContain('data-record-id="rec-rx-ortho"');
  });

  it("미분류 기록에만 진료과 정하기, 보기 전용이면 없음", async () => {
    const { repo } = setup();
    const out = await render(repo, EMPTY_FILTER);
    expect((out.match(/data-testid="assign-department"/g) ?? []).length).toBe(1);
    expect(out).toMatch(/data-record-id="rec-rx-unclassified"[\s\S]*?assign-department/);
    expect(await render(repo, EMPTY_FILTER, false)).not.toContain("assign-department");
  });

  it("진료과 정하기 목록에는 사용 중지 코드가 없다(필터 목록에는 기록이 있으면 남음)", async () => {
    const { store, repo } = setup();
    const ent = DEPARTMENTS.find((d) => d.code === "ENT")!;
    const saved = ent.active;
    (ent as { active: boolean }).active = false;
    try {
      store.records.find((r) => r.id === "rec-rx-ortho")!.department_code = "ENT";
      const out = await render(repo, EMPTY_FILTER);
      const assign = out.match(/data-testid="assign-department"[\s\S]*?<\/form>/)?.[0] ?? "";
      expect(assign).not.toContain('value="ENT"');
      expect(assign).toContain('value="OS"');
      const filterForm = out.match(/<form[^>]*method="get"[\s\S]*?<\/form>/)?.[0] ?? "";
      expect(filterForm).toContain('value="ENT"');
    } finally {
      (ent as { active: boolean }).active = saved;
    }
  });

  it("AC-F03-3 권한 없는 프로필은 전환 목록에 없고 직접 요청은 not_found", async () => {
    const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
    // 김지훈(아들)의 권한을 없앤다.
    seed.family = seed.family.filter((x) => x.member !== "jihun");
    seed.dose_checks = seed.dose_checks.filter((c) => c.checked_by !== "jihun");
    seed.current_user = "jihun";
    const repo = createMemoryRepository(storeOf(seed));
    expect((await repo.listProfiles()).map((p) => p.profile.id)).not.toContain("p-youngsoo");
    await expect(repo.listTimeline("p-youngsoo")).rejects.toMatchObject({ code: "not_found" });
    await expect(repo.getRecord("rec-rx-internal")).rejects.toBeInstanceOf(DataAccessError);
  });

  it("진료과 지정: 편집 권한·기준표 코드·미분류만, 출처 user와 감사 1건", async () => {
    const { store, repo } = setup();
    await expect(repo.setRecordDepartment("rec-rx-unclassified", "ZZ")).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.setRecordDepartment("rec-rx-internal", "OS")).rejects.toMatchObject({ code: "invalid" });
    const r = await repo.setRecordDepartment("rec-rx-unclassified", "IM-CARD");
    expect(r).toMatchObject({ department_code: "IM-CARD", department_source: "user" });
    expect(store.audit_logs?.filter((a) => a.action === "record_department_set")).toHaveLength(1);
    // 보기 전용 가족은 지정 불가
    const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
    seed.family = seed.family.map((x) => (x.member === "jihun" ? { ...x, preset: "view" } : x));
    seed.dose_checks = seed.dose_checks.filter((c) => c.checked_by !== "jihun");
    seed.current_user = "jihun";
    const viewer = createMemoryRepository(storeOf(seed));
    await expect(viewer.setRecordDepartment("rec-rx-unclassified", "IM")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("기록 상세는 미확인 기록도 열리고 볼 수 있는 원본 페이지만 준다(F-03-R2)", async () => {
    const { store, repo } = setup();
    store.document_pages = [
      { id: "pg1", document_id: "doc-rx-internal", page_no: 1, storage_path: "x/1.jpg", masked_at: "2026-12-01T00:00:00Z", hidden_at: null },
      { id: "pg2", document_id: "doc-rx-internal", page_no: 2, storage_path: "x/2.jpg", masked_at: "2026-12-01T00:00:00Z", hidden_at: "2026-12-02T00:00:00Z" },
      { id: "pg3", document_id: "doc-rx-internal", page_no: 3, storage_path: "x/3.jpg", masked_at: null, hidden_at: null },
    ] as never;
    expect((await repo.getRecord("rec-rx-internal")).pages).toEqual([{ id: "pg1", page_no: 1 }]);
    expect((await repo.getRecord("rec-rx-unconfirmed")).record.user_confirmed).toBe(false);
  });
});
