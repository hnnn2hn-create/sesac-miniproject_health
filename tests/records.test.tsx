// S2-2 행 단위 확인과 수동 입력(F-01-R6·R7, 8.6 매핑, 8.7 MG-1~5, 5.3.3 M-07·DEP-1~6, AC-F01-6·10·11, AC-F03-5).
// 순수 함수(lib/records, lib/extraction/fields)와 시연 저장소의 확인 저장을 본다. DB 함수·RLS는 supabase/tests/11_records.test.sql.
import { hashShareToken } from "@/lib/share/link";
import { readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManualScreen } from "@/components/demo/screens/manual";
import { ReviewScreen } from "@/components/demo/screens/review";
import { ko } from "@/lib/copy/ko";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, NewDocumentPage } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { createAnthropicExtractor } from "@/lib/extraction/anthropic";
import { fakeExtract } from "@/lib/extraction/fake";
import { manualFieldGroups, manualRows, parseFieldInput, rowsToExtraction } from "@/lib/extraction/fields";
import { EXTRACTABLE_TYPES, EXTRACTION_SCHEMA_VERSION } from "@/lib/extraction/schema";
import { buildFieldRows } from "@/lib/extraction/validate";
import {
  type ExistingMedication,
  type MedicationLine,
  MERGE_WINDOW_DAYS,
  planConfirmation,
  planMedicationMerge,
} from "@/lib/records/confirm";
import {
  applyUserDepartment,
  DEPARTMENT_TABLE_STATUS,
  DEPARTMENT_TABLE_VERSION,
  DEPARTMENTS,
  departmentAndChildren,
  departmentFromInstitution,
  matchDepartment,
  resolveDepartment,
} from "@/lib/records/departments";
import { deriveReview, existingMedications, planFromSubmission, visitsOf } from "@/lib/records/review";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runWorker, type WorkerBackend } from "@/lib/worker/run";

const NOW = new Date("2026-12-16T03:00:00Z"); // KST 2026-12-16 12:00
const TODAY = "2026-12-16";
const titles = ko.demo.records.titles;
const noDept = { code: null, raw: null, source: null, estimated: false } as const;

// ── 진료과 기준표(D-09)와 M-07 ──
describe("진료과 기준표(D-09, DEP-1·2·5·6)", () => {
  it("DEP-1 1단계 진료과와 내과 세부 분과 9개가 있고, 검토 전 초안·버전이 표시된다(DEP-6)", () => {
    const names = DEPARTMENTS.map((d) => d.name);
    for (const n of ["내과", "신경과", "정신건강의학과", "외과", "정형외과", "신경외과", "심장혈관흉부외과", "성형외과", "마취통증의학과",
      "산부인과", "소아청소년과", "안과", "이비인후과", "피부과", "비뇨의학과", "영상의학과", "방사선종양학과", "병리과", "진단검사의학과",
      "재활의학과", "핵의학과", "가정의학과", "응급의학과", "직업환경의학과", "예방의학과", "치과", "한방", "기타"]) {
      expect(names).toContain(n);
    }
    expect(DEPARTMENTS.filter((d) => d.parent === "IM")).toHaveLength(9);
    expect(new Set(DEPARTMENTS.map((d) => d.code)).size).toBe(DEPARTMENTS.length);
    expect(DEPARTMENT_TABLE_VERSION).toMatch(/^d09-/);
    expect(DEPARTMENT_TABLE_STATUS).toContain("Q-26");
  });

  it("DEP-2 별칭은 공백·괄호를 지운 뒤 완전 일치만 쓴다(부분 일치 없음)", () => {
    expect(matchDepartment("순환기내과")).toBe("IM-CARD");
    expect(matchDepartment("심장 내과")).toBe("IM-CARD");
    expect(matchDepartment("(심혈관내과)")).toBe("IM-CARD");
    expect(matchDepartment("정형외과")).toBe("OS");
    expect(matchDepartment("소아과")).toBe("PD");
    expect(matchDepartment("정형외과 클리닉")).toBeNull();
    expect(matchDepartment("내과 2")).toBeNull();
    expect(matchDepartment("")).toBeNull();
  });

  it("D-09 심평원 진료과목 코드(KR Core v1.0.2) 00~26·49와 대응하고 별칭이 진료과끼리 겹치지 않는다", () => {
    const hira = new Map(DEPARTMENTS.filter((d) => d.hira).map((d) => [d.hira, d.code]));
    for (let i = 0; i <= 26; i++) expect(hira.has(String(i).padStart(2, "0"))).toBe(true);
    expect(hira.get("20")).toBe("TB");
    expect(hira.get("49")).toBe("DEN");
    expect(hira.size).toBe(DEPARTMENTS.filter((d) => d.hira).length);
    const seen = new Map<string, string>();
    for (const d of DEPARTMENTS) {
      for (const n of [d.name, ...d.aliases]) {
        const key = n.replace(/[\s()]/g, "");
        expect(seen.get(key) ?? d.code).toBe(d.code);
        seen.set(key, d.code);
      }
    }
  });

  it("D-09 치과·한방 세부 과 이름은 치과·한방으로 매칭된다", () => {
    expect(matchDepartment("결핵과")).toBe("TB");
    expect(matchDepartment("치주과")).toBe("DEN");
    expect(matchDepartment("구강악안면외과")).toBe("DEN");
    expect(matchDepartment("한방내과")).toBe("KM");
    expect(matchDepartment("침구과")).toBe("KM");
    expect(departmentFromInstitution("가상한방내과의원")).toBe("KM");
    expect(departmentFromInstitution("가상치과의원")).toBe("DEN");
    expect(departmentFromInstitution("가상소아치과")).toBe("DEN");
  });

  it("DEP-5 내과를 고르면 IM과 세부 분과 전부, 순환기내과는 자기만", () => {
    expect(departmentAndChildren("IM")).toHaveLength(10);
    expect(departmentAndChildren("IM-CARD")).toEqual(["IM-CARD"]);
  });
});

describe("M-07 진료과 결정(DEP-3·4)", () => {
  const visit = { record_type: "visit", user_confirmed: true, occurred_on: "2026-11-02", institution_name: "가상의원", department_code: "OS" };

  it("DEP-3 ① 인쇄된 진료과가 기준표와 맞으면 document(추정 아님)", () => {
    expect(resolveDepartment({ printed: "정형외과", institution: "가상내과의원", date: "2026-11-02", visits: [visit] })).toEqual({
      code: "OS",
      raw: "정형외과",
      source: "document",
      estimated: false,
    });
  });

  it("DEP-3 ② 인쇄된 진료과가 없으면 같은 기관·같은 날 확정 진료 기록의 진료과(추정)", () => {
    const d = resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-02", visits: [visit] });
    expect(d).toMatchObject({ code: "OS", source: "same_day_visit", estimated: true });
    // 날짜·기관이 다르거나 확정 전이면 쓰지 않는다
    expect(resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-03", visits: [visit] }).code).toBeNull();
    expect(resolveDepartment({ printed: null, institution: "다른의원", date: "2026-11-02", visits: [visit] }).code).toBeNull();
    expect(resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-02", visits: [{ ...visit, user_confirmed: false }] }).code).toBeNull();
    expect(resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-02", visits: [{ ...visit, record_type: "prescription" }] }).code).toBeNull();
  });

  it("DEP-3 ③ 기관명에 진료과 이름이 있으면 그 진료과(추정), 더 긴 이름을 우선하고 둘 이상이면 정하지 않는다", () => {
    expect(departmentFromInstitution("가상정형외과의원")).toBe("OS");
    expect(departmentFromInstitution("서울소아청소년과의원")).toBe("PD");
    expect(departmentFromInstitution("가상한의원")).toBe("KM");
    expect(departmentFromInstitution("가상내과정형외과의원")).toBeNull();
    expect(departmentFromInstitution("가상의원")).toBeNull();
    expect(resolveDepartment({ printed: "알 수 없는 과", institution: "가상정형외과의원", date: null, visits: [] })).toMatchObject({
      code: "OS",
      raw: "알 수 없는 과",
      source: "institution_name",
      estimated: true,
    });
  });

  it("DEP-3 ① → ② → ③ 순서: 같은 날 기록이 기관명보다 먼저다", () => {
    const d = resolveDepartment({
      printed: null,
      institution: "가상내과의원",
      date: "2026-11-02",
      visits: [{ ...visit, institution_name: "가상내과의원", department_code: "IM-CARD" }],
    });
    expect(d).toMatchObject({ code: "IM-CARD", source: "same_day_visit" });
  });

  it("DEP-3 ④ 단서가 없으면 미분류, 사용자가 바꾸면 source = user", () => {
    const none = resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-02", visits: [] });
    expect(none).toEqual(noDept);
    expect(applyUserDepartment(none, "DER")).toEqual({ code: "DER", raw: null, source: "user", estimated: false });
    const est = resolveDepartment({ printed: null, institution: "가상정형외과의원", date: null, visits: [] });
    expect(applyUserDepartment(est, "OS")).toBe(est); // 같은 값을 고르면 원래 판정 유지
    expect(() => applyUserDepartment(none, "XX")).toThrow();
  });

  it("DEP-4 약 이름만 있고 단서가 없는 처방전은 미분류(약 이름으로 추정하지 않음)", () => {
    const rx = fakeExtract("prescription");
    rx.fields.department = { value: null, confidence: 0, source: { page: 1, bbox: null }, absent_reason: "not_on_document" };
    rx.institution.value = "가상의원";
    const { rows } = buildFieldRows(rx, NOW);
    const values = Object.fromEntries(rows.map((r) => [r.field_path, r.value_json]));
    expect(values["items[0].drug_name"]).toBeTruthy();
    expect(resolveDepartment({ printed: null, institution: "가상의원", date: "2026-11-02", visits: [] }).code).toBeNull();
  });

  it("AC-F03-5 진료과가 인쇄되지 않은 처방전 + 같은 날·같은 기관 확정 영수증(정형외과) → 정형외과 '추정', 단서 없는 처방전은 미분류", () => {
    const receiptRecord = { record_type: "visit", user_confirmed: true, occurred_on: "2026-11-02", institution_name: "가상의원", department_code: "OS" };
    const ctx = (institution: string) => {
      const rx = fakeExtract("prescription");
      rx.institution.value = institution;
      rx.fields.department = { value: null, confidence: 0, source: { page: 1, bbox: null }, absent_reason: "not_on_document" };
      rx.fields.items = [rx.fields.items[0]];
      return {
        documentType: "prescription" as const,
        rows: buildFieldRows(rx, NOW).rows,
        medications: [],
        visits: [receiptRecord],
        now: NOW,
        titles,
      };
    };
    const withReceipt = planFromSubmission(ctx("가상의원"), { edits: {}, checked: [], line_choices: {}, merge_decisions: {} });
    expect(withReceipt.ok).toBe(true);
    if (!withReceipt.ok) return;
    expect(withReceipt.plan.records[0]).toMatchObject({ record_type: "prescription", department_code: "OS", department_source: "same_day_visit" });

    const noClue = planFromSubmission(ctx("가상의원2"), { edits: {}, checked: [], line_choices: {}, merge_decisions: {} });
    expect(noClue.ok && noClue.plan.records[0].department_code).toBeNull();

    // 화면: 서류 정보 단위에서 기본값 정형외과와 "추정" 표시
    const c = ctx("가상의원");
    const out = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={c.rows} visits={c.visits} now={NOW.toISOString()} />);
    expect(out).not.toContain(ko.demo.review.department.estimated); // 처음은 약 단위 화면
    const screen = renderToStaticMarkup(
      <ReviewScreen documentType="medical_receipt" rows={buildFieldRows(fakeExtract("medical_receipt"), NOW).rows} now={NOW.toISOString()} />,
    );
    expect(screen).toContain('data-testid="department"');
  });
});

// ── 8.6 매핑 ──
describe("8.6 필드 → 기록 매핑", () => {
  const plan = (documentType: Parameters<typeof planConfirmation>[0]["documentType"], values: Record<string, unknown>, extra = {}) =>
    planConfirmation({ documentType, values, department: noDept, existing: [], today: TODAY, titles, ...extra });

  it("medical_receipt → visit 1건(진료 시작일, 없으면 발행일)", () => {
    expect(plan("medical_receipt", { visit_start: "2026-11-02", institution: "가상의원" }).records).toMatchObject([
      { record_type: "visit", occurred_on: "2026-11-02", institution_name: "가상의원", title: titles.visit },
    ]);
    expect(plan("medical_receipt", { issued_at: "2026-11-03" }).records[0].occurred_on).toBe("2026-11-03");
    expect(plan("medical_receipt", {}).errors).toEqual(["date_missing"]);
  });

  it("itemized_bill → 사용자가 고른 항목만 test/surgery", () => {
    const values = {
      issued_at: "2026-11-02",
      "lines[0].item_name": "혈액검사",
      "lines[1].item_name": "주사",
      "lines[2].item_name": "봉합술",
      "lines[2].performed_on": "2026-11-01",
    };
    const p = plan("itemized_bill", values, { lineChoices: { 0: "test", 2: "surgery" } });
    expect(p.records.map((r) => [r.record_type, r.title, r.occurred_on])).toEqual([
      ["test", "혈액검사", "2026-11-02"],
      ["surgery", "봉합술", "2026-11-01"],
    ]);
    expect(plan("itemized_bill", values).records).toEqual([]);
  });

  it("prescription → 처방 기록 1건 + 약 행마다 약, 질병분류기호가 있으면 진단 기록(KCD)", () => {
    const p = plan("prescription", {
      prescribed_on: "2026-11-02",
      institution: "가상내과의원",
      diagnosis_code: "I10",
      "items[0].drug_name": "가상정",
      "items[0].dose_per_time": 1,
      "items[0].dose_unit": "정",
      "items[0].times_per_day": 2,
      "items[0].total_days": 30,
      "items[1].drug_name": "나상정",
      "items[1].total_days": 3,
    });
    expect(p.records.map((r) => r.record_type)).toEqual(["prescription", "diagnosis"]);
    expect(p.records[1]).toMatchObject({ code_system: "KCD", code: "I10", title: titles.diagnosisCode("I10") });
    expect(p.medications).toHaveLength(2);
    expect(p.medications[0]).toMatchObject({
      op: "insert",
      line: { drug_name_raw: "가상정", course_start: "2026-11-02", expected_end_date: "2026-12-01", status: "ended", from_prescription: true },
    });
    expect(p.medications[1].line).toMatchObject({ expected_end_date: "2026-11-04" });
    expect(plan("prescription", { prescribed_on: "2026-11-02", "items[0].drug_name": "가상정" }).records).toHaveLength(1);
  });

  it("pharmacy_receipt → 처방 기록 1건(조제일) + 약(1회량·횟수 없음)", () => {
    const p = plan("pharmacy_receipt", { dispensed_on: "2026-12-10", "items[0].drug_name": "가상정", "items[0].total_days": 14 });
    expect(p.records).toMatchObject([{ record_type: "prescription", occurred_on: "2026-12-10" }]);
    expect(p.medications[0].line).toMatchObject({ dose_per_time: null, times_per_day: null, from_prescription: false, status: "active" });
  });

  it("diagnosis_certificate → 진단 기록 1건(병명·진단일·코드)", () => {
    expect(plan("diagnosis_certificate", { diagnosis_name: "가상병", diagnosed_on: "2026-11-02", diagnosis_code: "J00" }).records).toMatchObject([
      { record_type: "diagnosis", title: "가상병", code_system: "KCD", code: "J00" },
    ]);
  });

  it("other → 기록 없음(보관만)", () => {
    expect(plan("other", { issued_at: "2026-11-02" })).toMatchObject({ records: [], medications: [], errors: [] });
  });

  it("약품명이 빈 줄은 저장하지 않고 오류로 알린다", () => {
    expect(plan("prescription", { prescribed_on: "2026-11-02", "items[0].drug_name": "" }).errors).toEqual(["drug_name_missing"]);
  });
});

// ── 8.7 복약 병합 ──
describe("8.7 복약 중복 병합(MG-1~5)", () => {
  const line = (over: Partial<MedicationLine> = {}): MedicationLine => ({
    record_key: 0,
    item_index: 0,
    drug_name_raw: "가상정 10mg",
    drug_code: null,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 3,
    total_days: 5,
    instructions_raw: "식후",
    is_prn: false,
    course_start: "2026-11-03",
    expected_end_date: "2026-11-07",
    status: "ended",
    from_prescription: false,
    ...over,
  });
  const existing = (over: Partial<ExistingMedication> = {}): ExistingMedication => ({
    id: "m1",
    source_kind: "document",
    drug_name_raw: "가상정10mg",
    drug_code: null,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 3,
    total_days: 5,
    instructions_raw: "식후 30분",
    course_start: "2026-11-02",
    status: "active",
    from_prescription: true,
    ...over,
  });

  it("AC-F01-6 / MG-1 같은 약(이름 정규화)·처방일 차이 3일 이하면 합친다(약 1건, 출처 추가)", () => {
    const r = planMedicationMerge([line()], [existing()], {}, TODAY);
    expect(r.medications).toEqual([expect.objectContaining({ op: "merge", medication_id: "m1", decision: "auto" })]);
    expect(MERGE_WINDOW_DAYS).toBe(3);
    expect(planMedicationMerge([line({ course_start: "2026-11-05" })], [existing()], {}, TODAY).medications[0].op).toBe("merge");
    expect(planMedicationMerge([line({ course_start: "2026-11-06" })], [existing()], {}, TODAY).medications[0].op).toBe("insert");
    expect(planMedicationMerge([line({ drug_name_raw: "다른정" })], [existing()], {}, TODAY).medications[0].op).toBe("insert");
    // drug_code가 있으면 코드로 본다
    expect(planMedicationMerge([line({ drug_code: "A1" })], [existing({ drug_code: "A1", drug_name_raw: "딴이름" })], {}, TODAY).medications[0].op).toBe(
      "merge",
    );
  });

  it("MG-2 처방전 값을 우선한다: 기존이 약봉투뿐이고 새 것이 처방전이면 새 값으로 덮고, 반대면 기존 값을 지킨다", () => {
    const fromBag = existing({ from_prescription: false, instructions_raw: "봉투 용법", course_start: "2026-11-03", dose_per_time: null, times_per_day: null });
    const rx = planMedicationMerge([line({ from_prescription: true, course_start: "2026-11-02", instructions_raw: "처방 용법" })], [fromBag], {}, TODAY);
    expect(rx.medications[0]).toMatchObject({ op: "merge", set: { instructions_raw: "처방 용법", course_start: "2026-11-02", dose_per_time: 1 } });
    const bag = planMedicationMerge([line({ instructions_raw: "봉투 용법", dose_per_time: null, times_per_day: null })], [existing()], {}, TODAY);
    expect(bag.medications[0]).toMatchObject({ op: "merge", set: { instructions_raw: "식후 30분", course_start: "2026-11-02", dose_per_time: 1 } });
  });

  it("MG-3 1회량·횟수가 다르면 자동으로 합치지 않고 고르게 한다(하나 고르기 / 따로 두기)", () => {
    const conflict = planMedicationMerge([line({ times_per_day: 2 })], [existing()], {}, TODAY);
    expect(conflict.medications).toEqual([]);
    expect(conflict.conflicts).toEqual([
      expect.objectContaining({ item_index: 0, medication_id: "m1", existing: expect.objectContaining({ times_per_day: 3 }), incoming: expect.objectContaining({ times_per_day: 2 }) }),
    ]);
    const keep = planMedicationMerge([line({ times_per_day: 2 })], [existing()], { 0: "use_existing" }, TODAY);
    expect(keep.medications[0]).toMatchObject({ op: "merge", decision: "use_existing", set: { times_per_day: 3 } });
    const useNew = planMedicationMerge([line({ times_per_day: 2 })], [existing()], { 0: "use_new" }, TODAY);
    expect(useNew.medications[0]).toMatchObject({ op: "merge", decision: "use_new", set: { times_per_day: 2 } });
    const separate = planMedicationMerge([line({ times_per_day: 2 })], [existing()], { 0: "separate" }, TODAY);
    expect(separate.medications[0]).toMatchObject({ op: "insert", separate_from: "m1" });
  });

  it("MG-5 직접 등록 약은 자동 병합하지 않고 같은 이름을 알려 준다", () => {
    const r = planMedicationMerge([line()], [existing({ id: "s1", source_kind: "self_report" })], {}, TODAY);
    expect(r.medications[0].op).toBe("insert");
    expect(r.self_report_same_name).toEqual(["가상정10mg"]);
  });
});

// ── 필드 템플릿·수동 입력 ──
describe("확인 화면 값 고치기와 수동 입력(F-01-R7)", () => {
  it("모든 유형의 가짜 추출 필드 행으로 같은 스키마 객체를 다시 만들 수 있다", () => {
    for (const type of EXTRACTABLE_TYPES) {
      const { rows } = buildFieldRows(fakeExtract(type), NOW);
      expect(rowsToExtraction(type, rows), type).not.toBeNull();
    }
  });

  it("값을 고치면 M-04를 다시 계산한다(범위 밖 1일 횟수 → 확인 필요, 고친 칸은 확인한 것으로)", () => {
    const { rows } = buildFieldRows(fakeExtract("prescription"), NOW);
    const r = deriveReview("prescription", rows, { "items[0].times_per_day": "9" }, NOW);
    expect(r.ok && r.rows.find((x) => x.field_path === "items[0].times_per_day")).toMatchObject({ validation_status: "fail", needs_attention: true });
    expect(r.ok && r.edited.has("items[0].times_per_day")).toBe(true);
    expect(deriveReview("prescription", rows, { "items[0].times_per_day": "두 번" }, NOW)).toEqual({ ok: false, code: "invalid_input" });
    expect(deriveReview("prescription", rows, { "없는.칸": "1" }, NOW).ok).toBe(false);
  });

  it("AC-F01-4 서버 재계산: 확인하지 않은 ⚠ 칸이 있으면 저장 계획을 만들지 않는다", () => {
    const { rows } = buildFieldRows(fakeExtract("prescription"), NOW);
    const ctx = { documentType: "prescription" as const, rows, medications: [], visits: [], now: NOW, titles };
    expect(planFromSubmission(ctx, { edits: {}, checked: [], line_choices: {}, merge_decisions: {} })).toMatchObject({ ok: false, code: "unchecked" });
    const attention = rows.filter((r) => r.needs_attention).map((r) => r.field_path);
    expect(planFromSubmission(ctx, { edits: {}, checked: attention, line_choices: {}, merge_decisions: {} }).ok).toBe(true);
    expect(planFromSubmission(ctx, { edits: {}, checked: attention, line_choices: {}, department_code: "ZZ", merge_decisions: {} })).toMatchObject({
      ok: false,
      code: "invalid_input",
    });
  });

  it("수동 입력: 중요 칸(critical·기관)을 먼저, 나머지는 '더 입력하기'로", () => {
    const g = manualFieldGroups("prescription", 2);
    expect(g.primary).toEqual(expect.arrayContaining(["prescribed_on", "institution", "items[0].drug_name", "items[1].total_days"]));
    expect(g.more).toEqual(expect.arrayContaining(["issued_at", "department", "diagnosis_code"]));
    expect(g.primary).not.toContain("diagnosis_code");
    const out = renderToStaticMarkup(
      <ManualScreen documentId="d" documentType="prescription" pages={[]} canEdit save={async () => ({ ok: true })} reviewHref="/" />,
    );
    expect(out).toContain('data-field="items[0].drug_name"');
    expect(out).not.toContain('data-field="diagnosis_code"');
    expect(out).toContain(ko.demo.manual.more);
  });

  it("수동 입력 저장 행: 같은 스키마, confidence 1, 서버가 M-04 계산(빈 칸은 서류에 없음)", () => {
    const rows = manualRows("prescription", { prescribed_on: "2026-11-02", institution: "가상의원", "items[0].drug_name": "가상정", "items[0].times_per_day": 9 }, 1, 1, NOW);
    expect(rows).not.toBeNull();
    const byPath = new Map(rows!.map((r) => [r.field_path, r]));
    expect(byPath.get("items[0].times_per_day")).toMatchObject({ validation_status: "fail", needs_attention: true, confidence: 1 });
    expect(byPath.get("items[0].dose_per_time")).toMatchObject({ value_json: null, absent_reason: "not_on_document", needs_attention: true });
    expect(byPath.has("patient_name")).toBe(false);
    expect(parseFieldInput("items[0].total_days", "3.5")).toEqual({ ok: false });
    expect(parseFieldInput("amounts.total_paid", "12,000")).toEqual({ ok: true, value: 12000 });
  });
});

// ── 시연 저장소: 확인 저장(DB confirm_document와 같은 규칙) ──
function demoStore(day = "2026-12-14") {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const built = buildStore(seed, day);
  if (!built.ok) throw new Error(built.errors.join("\n"));
  const store: DemoStore = built.store;
  const repo = createMemoryRepository(store, { now: () => NOW });
  return { store, repo };
}

function addReviewDoc(store: DemoStore, id: string, type: "prescription" | "pharmacy_receipt", mutate?: (rows: ReturnType<typeof buildFieldRows>["rows"]) => void) {
  store.documents.push({
    id,
    profile_id: "p-youngsoo",
    document_type: type,
    document_type_source: "model",
    status: "needs_review",
    issued_at: null,
    institution_name: null,
    identifier_masked: true,
    created_at: NOW.toISOString(),
  });
  (store.document_pages ??= []).push({
    id: `${id}-p1`,
    document_id: id,
    page_no: 1,
    storage_path: `p-youngsoo/${id}/1.jpg`,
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
  const ext = `ext-${id}`;
  (store.extractions ??= []).push({
    id: ext,
    document_id: id,
    job_id: `job-${id}`,
    status: "done",
    provider: "anthropic",
    model_id: "fake",
    prompt_version: "p",
    schema_version: "1.3.0",
    raw_json: null,
    validation_report: null,
    error_code: null,
    latency_ms: 1,
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: 0,
    created_at: NOW.toISOString(),
  });
  const { rows } = buildFieldRows(fakeExtract(type), NOW);
  mutate?.(rows);
  for (const [i, r] of rows.entries()) {
    (store.extraction_fields ??= []).push({ ...r, id: `${ext}-f${i}`, extraction_id: ext, confirmed_value_json: null });
  }
  return ext;
}

async function confirmAll(repo: ReturnType<typeof demoStore>["repo"], id: string, decisions = {}) {
  const review = await repo.getReview(id);
  const result = planFromSubmission(
    {
      documentType: review.document.document_type as "prescription",
      rows: review.fields,
      medications: existingMedications(review.medications, review.prescription_backed),
      visits: visitsOf(review.records),
      now: NOW,
      titles,
    },
    { edits: {}, checked: review.fields.filter((f) => f.needs_attention).map((f) => f.field_path), line_choices: {}, merge_decisions: decisions },
  );
  if (!result.ok) return result;
  await repo.confirmDocument({ document_id: id, extraction_id: review.extraction!.id, values: result.values, plan: result.plan });
  return result;
}

describe("시연 저장소 확인 저장(F-01-R6, 8.6·8.7)", () => {
  it("확인 화면 재료: 최근 done 추출, 볼 수 있는 페이지, 같은 프로필 약·기록", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    const review = await repo.getReview("d-rx");
    expect(review.extraction?.id).toBe("ext-d-rx");
    expect(review.pages).toEqual([{ id: "d-rx-p1", page_no: 1 }]);
    expect(review.medications.length).toBeGreaterThan(0);
    expect(Object.values(review.prescription_backed).some(Boolean)).toBe(true);
  });

  it("처방전 확인 → 확정 기록·약 저장, 서류 confirmed, 필드 확인 값, 감사 기록", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    const before = store.medications.length;
    const result = await confirmAll(repo, "d-rx");
    expect(result.ok).toBe(true);
    const doc = store.documents.find((d) => d.id === "d-rx")!;
    expect(doc).toMatchObject({ status: "confirmed", issued_at: "2026-11-02", institution_name: "가상내과의원" });
    const recs = store.records.filter((r) => r.source_document_id === "d-rx");
    expect(recs).toEqual([expect.objectContaining({ record_type: "prescription", user_confirmed: true, department_code: "IM", department_source: "document" })]);
    expect(recs[0].source_field_ids?.length).toBeGreaterThan(0);
    expect(store.medications.length).toBe(before + 3);
    expect(store.extraction_fields?.filter((f) => f.extraction_id === "ext-d-rx").every((f) => f.confirmed_value_json !== null || f.value_json === null)).toBe(true);
    expect(store.audit_logs?.map((a) => a.action)).toContain("document_confirmed");
    // 다시 확인할 수 없다
    await expect(repo.confirmDocument({ document_id: "d-rx", extraction_id: "ext-d-rx", values: {}, plan: { records: [], medications: [], conflicts: [], errors: [], self_report_same_name: [] } })).rejects.toMatchObject({ code: "invalid" });
  });

  it("AC-F01-6 같은 약이 처방전과 약봉투로 각각 확인되면 medications 1건, 출처 문서 2건", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    addReviewDoc(store, "d-bag", "pharmacy_receipt", (rows) => {
      // 약봉투의 첫 약을 처방전 첫 약과 같은 이름으로(조제일 11-03, 처방일 11-02와 1일 차이)
      for (const r of rows) {
        if (r.field_path === "items[0].drug_name") r.value_json = "암로디핀베실산염정 5mg";
        if (r.field_path === "dispensed_on") r.value_json = "2026-11-03";
        // 가짜 약봉투 2번째 줄은 약품명이 비어 있다(V-03): 사용자가 고친 것으로 둔다
        if (r.field_path === "items[1].drug_name") r.value_json = "가상봉투정";
      }
    });
    expect((await confirmAll(repo, "d-rx")).ok).toBe(true);
    const bag = await confirmAll(repo, "d-bag");
    expect(bag.ok).toBe(true);
    const meds = store.medications.filter((m) => m.drug_name_raw === "암로디핀베실산염정 5mg" && m.course_start === "2026-11-02");
    expect(meds).toHaveLength(1);
    const docs = new Set(meds[0].source_record_ids.map((rid) => store.records.find((r) => r.id === rid)?.source_document_id));
    expect([...docs].sort()).toEqual(["d-bag", "d-rx"]);
    expect(store.audit_logs?.filter((a) => a.action === "medication_merged")).toHaveLength(1);
  });

  it("MG-3 용법이 다르면 선택 전에는 저장하지 않고, '따로 두기'를 고르면 2건 + 감사", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    addReviewDoc(store, "d-rx2", "prescription", (rows) => {
      for (const r of rows) {
        if (r.field_path === "prescribed_on") r.value_json = "2026-11-04";
        if (r.field_path === "items[0].times_per_day") r.value_json = 2;
      }
    });
    await confirmAll(repo, "d-rx");
    const pending = await confirmAll(repo, "d-rx2");
    expect(pending).toMatchObject({ ok: false, code: "conflicts" });
    const saved = await confirmAll(repo, "d-rx2", { 0: "separate" });
    expect(saved.ok).toBe(true);
    expect(store.medications.filter((m) => m.drug_name_raw === "암로디핀베실산염정 5mg" && m.course_start >= "2026-11-02" && m.course_start <= "2026-11-04")).toHaveLength(2);
    expect(store.audit_logs?.map((a) => a.action)).toContain("medication_kept_separate");
  });

  it("보기 전용 가족은 확인·수동 입력 저장 불가(forbidden), 다른 프로필 약 병합은 invalid", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    const grant = store.profile_access.find((a) => a.profile_id === "p-youngsoo" && a.user_id === store.current_user_id)!;
    grant.can_edit = false;
    await expect(confirmAll(repo, "d-rx")).rejects.toBeInstanceOf(DataAccessError);
    await expect(repo.saveManualExtraction("d-rx", [], "1.3.0")).rejects.toMatchObject({ code: "forbidden" });
    grant.can_edit = true;
    const other = store.medications.find((m) => m.profile_id !== "p-youngsoo")!;
    const review = await repo.getReview("d-rx");
    const r = planFromSubmission(
      { documentType: "prescription", rows: review.fields, medications: [], visits: [], now: NOW, titles },
      { edits: {}, checked: review.fields.filter((f) => f.needs_attention).map((f) => f.field_path), line_choices: {}, merge_decisions: {} },
    );
    if (!r.ok) throw new Error(r.code);
    const plan = { ...r.plan, medications: [{ ...r.plan.medications[0], op: "merge" as const, medication_id: other.id, decision: "auto" as const, set: r.plan.medications[0].line }] };
    await expect(repo.confirmDocument({ document_id: "d-rx", extraction_id: "ext-d-rx", values: r.values, plan })).rejects.toMatchObject({ code: "invalid" });
  });

  it("수동 입력 저장: provider = manual, job_id null, 상태·출처 페이지 검사, 확인 화면은 새 행을 읽는다", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    const doc = store.documents.find((d) => d.id === "d-rx")!;
    doc.status = "manual";
    const rows = manualRows("prescription", { prescribed_on: "2026-11-05", institution: "가상의원", "items[0].drug_name": "가상정" }, 1, 1, NOW)!;
    const id = await repo.saveManualExtraction("d-rx", rows, EXTRACTION_SCHEMA_VERSION);
    expect(store.extractions?.find((e) => e.id === id)).toMatchObject({ provider: "manual", model_id: "manual", prompt_version: "manual", job_id: null, status: "done" });
    expect((await repo.getReview("d-rx")).extraction?.id).toBe(id);
    await expect(repo.saveManualExtraction("d-rx", rows.map((r) => ({ ...r, source_page: 2 })), "1.3.0")).rejects.toMatchObject({ code: "invalid" });
    doc.status = "confirmed";
    await expect(repo.saveManualExtraction("d-rx", rows, "1.3.0")).rejects.toMatchObject({ code: "invalid" });
    doc.status = "failed";
    doc.failure_code = "identifier_detected";
    await expect(repo.saveManualExtraction("d-rx", rows, "1.3.0")).rejects.toMatchObject({ code: "invalid" });
  });
});

// ── AC-F01-10·11 ──
describe("AC-F01-10·11 추출 호출 순서와 작업 등록", () => {
  it("AC-F01-10 동의 없는 프로필의 추출 요청은 외부 LLM 모의 서버 수신 0건(F-01-R12: begin·precheck가 먼저)", async () => {
    const { store } = demoStore();
    addReviewDoc(store, "d-x", "prescription");
    const doc = store.documents.find((d) => d.id === "d-x")!;
    doc.status = "extracting";
    store.extractions = [];
    store.jobs = [
      { id: "job-x", kind: "extract", document_id: "d-x", page_no: null, status: "queued", attempts: 0, run_after: NOW.toISOString(), locked_until: null, last_error_code: null, created_at: NOW.toISOString() },
    ];
    // 모의 서버: Anthropic 클라이언트의 messages.create가 받은 요청 수
    let received = 0;
    const client = { messages: { create: async () => { received += 1; throw new Error("호출되면 안 됨"); } } } as unknown as Anthropic;
    const extractor = createAnthropicExtractor("test-key", client);
    const objects = createMemoryObjectStore();
    const base = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects, now: () => NOW });

    // ① 처음부터 overseas_transfer 미동의: begin_extraction이 manual로 보낸다(DB 쪽은 10_extraction.test.sql)
    const noConsent: WorkerBackend = {
      ...base,
      async beginExtraction() {
        doc.status = "manual";
        await base.completeJob("job-x");
        return { outcome: "manual", extraction_id: null, document_type: "prescription" };
      },
    };
    expect((await runWorker(noConsent, { extractor })).map((l) => l.outcome)).toEqual(["manual"]);
    expect(received).toBe(0);

    // ② pending 행을 만든 뒤 철회: precheck_extraction이 막는다
    doc.status = "extracting";
    store.jobs[0] = { ...store.jobs[0], status: "queued", locked_until: null };
    const withdrawn: WorkerBackend = { ...base, precheckExtraction: async () => ({ ok: false, reason: "no_overseas_consent" }) };
    const logs = await runWorker(withdrawn, { extractor });
    expect(logs.map((l) => l.outcome)).toEqual(["blocked"]);
    expect(received).toBe(0);
  });

  it("AC-F01-11 10쪽 서류: 요청은 작업 등록까지만(5초 이내), 가림 확인 작업 10건, 추출 작업은 아직 없음", async () => {
    const { store, repo } = demoStore();
    const doc = await repo.createUploadDocument("p-youngsoo", "prescription");
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const started = Date.now();
    for (let n = 1; n <= 10; n += 1) {
      const page: NewDocumentPage = { page_no: n, mask_regions: [{ kind: "rrn", x: 0, y: 0, w: 1, h: 1 }], template_id: null, no_identifier_confirmed: false, mask_confirmed_at: "2026-12-16T00:00:00Z", sha256: "0".repeat(64), width_px: 10, height_px: 10 };
      await repo.putDocumentPage(doc.id, page, jpeg);
    }
    await repo.enqueueMaskCheck(doc.id, 10);
    expect(Date.now() - started).toBeLessThan(5000);
    const jobs = (store.jobs ?? []).filter((j) => j.document_id === doc.id);
    expect(jobs.filter((j) => j.kind === "mask_check")).toHaveLength(10);
    expect(jobs.filter((j) => j.kind === "extract")).toHaveLength(0);
    // 모든 쪽 통과 뒤 추출 작업 1건은 tests/worker.test.ts(시연 워커)와 11_records.test.sql(10쪽, DB)이 확인한다
  });
});

// ── 코드 검토 반영 ──
describe("검토 반영: 병합·선택값·기관명", () => {
  const line = (over: Partial<MedicationLine> = {}): MedicationLine => ({
    record_key: 0,
    item_index: 0,
    drug_name_raw: "가상정",
    drug_code: null,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 3,
    total_days: 5,
    instructions_raw: null,
    is_prn: false,
    course_start: "2026-12-10",
    expected_end_date: "2026-12-14",
    status: "ended",
    from_prescription: true,
    ...over,
  });
  const existing = (over: Partial<ExistingMedication> = {}): ExistingMedication => ({
    id: "m1",
    source_kind: "document",
    drug_name_raw: "가상정",
    drug_code: null,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 3,
    total_days: 30,
    instructions_raw: null,
    course_start: "2026-12-10",
    status: "active",
    from_prescription: true,
    ...over,
  });

  it("MG-1 병합해도 사용자가 그만둔 약(stopped_by_user)은 되살리지 않는다", () => {
    const r = planMedicationMerge([line()], [existing({ status: "stopped_by_user" })], {}, TODAY);
    expect(r.medications[0]).toMatchObject({ op: "merge", set: { status: "stopped_by_user" } });
    const use = planMedicationMerge([line({ times_per_day: 2 })], [existing({ status: "stopped_by_user" })], { 0: "use_new" }, TODAY);
    expect(use.medications[0]).toMatchObject({ op: "merge", set: { status: "stopped_by_user", times_per_day: 2 } });
  });

  it("MG-3 단위가 둘 다 있는데 다르면(정 vs mL) 자동으로 합치지 않는다", () => {
    expect(planMedicationMerge([line({ dose_unit: "mL" })], [existing()], {}, TODAY).conflicts).toHaveLength(1);
    expect(planMedicationMerge([line({ dose_unit: " 정 " })], [existing()], {}, TODAY).conflicts).toHaveLength(0);
    expect(planMedicationMerge([line({ dose_unit: null })], [existing()], {}, TODAY).conflicts).toHaveLength(0);
  });

  it("같은 서류에 같은 약이 두 줄: 용법이 같으면 한 번만, 다르면 MG-3 선택(따로·앞 줄 유지·뒤 줄 용법)", () => {
    const two = [line(), line({ item_index: 1 })];
    expect(planMedicationMerge(two, [], {}, TODAY).medications).toHaveLength(1);
    const diff = [line(), line({ item_index: 1, times_per_day: 2 })];
    const pending = planMedicationMerge(diff, [], {}, TODAY);
    expect(pending.conflicts).toEqual([expect.objectContaining({ item_index: 1, medication_id: null, with_item_index: 0 })]);
    expect(planMedicationMerge(diff, [], { 1: "separate" }, TODAY).medications).toHaveLength(2);
    const keep = planMedicationMerge(diff, [], { 1: "use_existing" }, TODAY).medications;
    expect(keep).toHaveLength(1);
    expect(keep[0].line.times_per_day).toBe(3);
    const useNew = planMedicationMerge(diff, [], { 1: "use_new" }, TODAY).medications;
    expect(useNew).toHaveLength(1);
    expect(useNew[0].line.times_per_day).toBe(2);
    // 기존 약에 합쳐진 앞 줄과 다른 용법의 뒤 줄 → use_new면 병합 결과 용법이 뒤 줄 값
    const merged = planMedicationMerge(diff, [existing()], { 1: "use_new" }, TODAY).medications;
    expect(merged).toEqual([expect.objectContaining({ op: "merge", set: expect.objectContaining({ times_per_day: 2 }) })]);
  });

  it("화면이 보낸 선택값 검사: 명세서 분류는 test·surgery·null, 병합 선택은 세 가지만 → 아니면 invalid_input", () => {
    const bill = buildFieldRows(fakeExtract("itemized_bill"), NOW).rows;
    const billCtx = { documentType: "itemized_bill" as const, rows: bill, medications: [], visits: [], now: NOW, titles };
    const checked = bill.filter((r) => r.needs_attention).map((r) => r.field_path);
    const base = { edits: {}, checked, merge_decisions: {} };
    expect(planFromSubmission(billCtx, { ...base, line_choices: { 0: "test" } }).ok).toBe(true);
    expect(planFromSubmission(billCtx, { ...base, line_choices: { 0: null } }).ok).toBe(true);
    for (const bad of [{ 0: "visit" }, { 99: "test" }, { x: "test" }, ["test"]]) {
      expect(planFromSubmission(billCtx, { ...base, line_choices: bad as never })).toMatchObject({ ok: false, code: "invalid_input" });
    }
    const rx = buildFieldRows(fakeExtract("prescription"), NOW).rows;
    const rxCtx = { documentType: "prescription" as const, rows: rx, medications: [], visits: [], now: NOW, titles };
    const rxChecked = rx.filter((r) => r.needs_attention).map((r) => r.field_path);
    expect(planFromSubmission(rxCtx, { edits: {}, checked: rxChecked, line_choices: { 0: "surgery" }, merge_decisions: {} })).toMatchObject({
      ok: false,
      code: "invalid_input",
    });
    expect(
      planFromSubmission(rxCtx, { edits: {}, checked: rxChecked, line_choices: {}, merge_decisions: { 0: "auto" as never } }),
    ).toMatchObject({ ok: false, code: "invalid_input" });
    expect(planFromSubmission(rxCtx, { edits: {}, checked: rxChecked, line_choices: {}, merge_decisions: { 0: "separate" } }).ok).toBe(true);
  });

  it("DEP-3 ③ 낱말 중간에 우연히 든 진료과 이름은 쓰지 않는다(부산과학의원 ≠ 산부인과)", () => {
    expect(departmentFromInstitution("부산과학의원")).toBeNull();
    expect(departmentFromInstitution("가상산부인과의원")).toBe("OG");
    expect(departmentFromInstitution("가상안과")).toBe("OPH");
    expect(departmentFromInstitution("가상정형외과 클리닉")).toBe("OS");
  });

  it("두 번 저장: 시연 저장소도 두 번째 확인을 거부하고 기록·약이 늘지 않는다", async () => {
    const { store, repo } = demoStore();
    addReviewDoc(store, "d-rx", "prescription");
    expect((await confirmAll(repo, "d-rx")).ok).toBe(true);
    const counts = [store.records.length, store.medications.length];
    await expect(confirmAll(repo, "d-rx")).rejects.toMatchObject({ code: "invalid" });
    expect([store.records.length, store.medications.length]).toEqual(counts);
  });
});

it("S5-3 S1→S2→S3 처방전 두 장 확정부터 가족 공유·폐기·중복 체크까지", async () => {
  const { store, repo } = demoStore(TODAY);
  const profile = "p-youngsoo";
  for (const id of ["demo-first", "demo-second"]) {
    addReviewDoc(store, id, "prescription", rows => {
      if (id === "demo-second") {
        for (const row of rows) {
          if (row.field_path.endsWith(".drug_name")) row.value_json = "가상" + row.value_json;
        }
      }
    });
    expect((await confirmAll(repo, id)).ok).toBe(true);
    expect(store.documents.find(d => d.id === id)?.status).toBe("confirmed");
    const record = (await repo.listTimeline(profile)).records.find(r => r.source_document_id === id);
    expect(record?.department_code).toBe("IM");
    expect((await repo.listMedications(profile)).some(m => m.source_record_ids.includes(record!.id))).toBe(true);
  }

  await repo.addSymptom(profile, {
    body_part: "무릎", severity: 3, started_on: TODAY, note: "시연용 증상 메모", include_in_card: true,
  });
  const { link, token } = await repo.createShareLink(profile, { ttlHours: 24, pin: null });
  const hash = hashShareToken(token);
  const opened = await repo.resolveShareLink(hash, null);
  expect(opened.status).toBe("ok");
  expect(JSON.stringify(opened.card)).toContain("시연용 증상 메모");
  expect((await repo.listShareLinks(profile)).find(l => l.id === link.id)?.view_count).toBe(1);
  await repo.revokeShareLink(link.id);
  expect(await repo.resolveShareLink(hash, null)).toMatchObject({ status: "revoked", card: null });

  const now = () => new Date("2026-12-16T12:12:00+09:00");
  const brother = createMemoryRepository(store, { actorUserId: "u-jihun", now });
  const sister = createMemoryRepository(store, { actorUserId: "u-jieun", now });
  const pending = (await brother.listDosesOn(profile, TODAY)).find(d => !d.log)!;
  await brother.checkDose(pending.dose.id);
  await expect(sister.checkDose(pending.dose.id)).rejects.toMatchObject({ code: "already_checked" });
  const checked = (await sister.listDosesOn(profile, TODAY)).find(d => d.dose.id === pending.dose.id);
  expect(checked?.log).toMatchObject({ checked_by_name: "김지훈", taken_at: now().toISOString() });
});
