// [MVP 전용 — 0b B-0에서 삭제] 가짜 추출 모듈. 실제 LLM 호출은 S2-1 평가셋 측정에서 붙인다(Q-07).
// 서류 유형별로 정해진 결과(부록 A 1.3.0 형식, 가상값)를 돌려준다.
// 확인 화면의 강조·개별 확인 흐름을 볼 수 있도록 일부 필드는 일부러 검증 규칙(PRD 8.10)에 걸리게 넣었다(FAKE_ATTENTION).
import type { ExtractableDocumentType, Extraction } from "./schema";

type Bbox = [number, number, number, number];

const f = <T>(value: T, confidence = 0.95, bbox: Bbox | null = null, page = 1) => ({
  value,
  confidence,
  source: { page, bbox },
});
const absent = (absent_reason: "not_on_document" | "unreadable" | "masked" | "not_extracted", page = 1) => ({
  value: null,
  confidence: 0,
  source: { page, bbox: null },
  absent_reason,
});

const common = (issuedAt: string, institution: string, confidence = 0.97) => ({
  schema_version: "1.3.0" as const,
  document_type_confidence: confidence,
  issued_at: f(issuedAt, 0.95, [0.62, 0.08, 0.88, 0.11]),
  institution: f(institution, 0.93),
  patient_name: absent("not_extracted"),
  user_confirmed: false,
});

const FIXTURES: { [K in ExtractableDocumentType]: Extract<Extraction, { document_type: K }> } = {
  prescription: {
    ...common("2026-11-02", "가상내과의원"),
    document_type: "prescription",
    fields: {
      prescribed_on: f("2026-11-02"),
      diagnosis_code: absent("not_on_document"),
      department: f("내과", 0.9),
      items: [
        {
          drug_name: f("암로디핀베실산염정 5mg", 0.91, [0.1, 0.42, 0.45, 0.45]),
          dose_per_time: f(1),
          dose_unit: f("정"),
          times_per_day: f(1),
          total_days: f(30),
          instructions: f("아침 식후 30분", 0.88),
        },
        {
          drug_name: f("메트포르민염산염정 500mg", 0.9, [0.1, 0.46, 0.45, 0.49]),
          dose_per_time: f(1),
          dose_unit: f("정"),
          times_per_day: f(2),
          // V-02: 총 투약일수 180일 초과(경고 대상).
          total_days: f(200, 0.71),
          instructions: f("아침·저녁 식후 30분", 0.86),
        },
        {
          drug_name: f("아토르바스타틴칼슘정 10mg", 0.89, [0.1, 0.5, 0.45, 0.53]),
          dose_per_time: f(0.5, 0.93),
          dose_unit: f("정"),
          // V-02: 1일 횟수 1~6 밖.
          times_per_day: f(0, 0.42),
          total_days: f(30),
          instructions: absent("unreadable"),
        },
      ],
    },
  },
  pharmacy_receipt: {
    ...common("2026-11-02", "가상약국"),
    document_type: "pharmacy_receipt",
    fields: {
      dispensed_on: f("2026-11-02"),
      items: [
        { drug_name: f("암로디핀베실산염정 5mg", 0.92), instructions: f("1일 1회 아침 식후"), total_days: f(30) },
        // V-03: 약 이름이 비어 있음.
        { drug_name: f("", 0.3), instructions: f("1일 2회 식후", 0.8), total_days: f(30) },
      ],
    },
  },
  medical_receipt: {
    ...common("2026-11-02", "가상내과의원"),
    document_type: "medical_receipt",
    fields: {
      visit_start: f("2026-11-02"),
      visit_end: f("2026-11-02"),
      department: f("내과", 0.9),
      patient_category: f("건강보험", 0.85),
      amounts: {
        covered_patient_share: f(4500),
        non_covered: f(0),
        // V-04: 4,500 + 0 ≠ 5,200(허용 오차 ±10원 초과).
        total_paid: f(5200, 0.64),
      },
    },
  },
  itemized_bill: {
    ...common("2026-11-02", "가상내과의원"),
    document_type: "itemized_bill",
    fields: {
      lines: [
        {
          item_name: f("재진진찰료", 0.9),
          code: f("AA254", 0.88),
          unit_price: f(12000),
          count: f(1),
          days: f(1),
          amount: f(12000),
          performed_on: f("2026-11-02"),
        },
        {
          item_name: f("일반혈액검사", 0.87),
          code: absent("unreadable"),
          unit_price: f(3000),
          count: f(2),
          days: f(1),
          // V-05: 3,000 × 2 × 1 ≠ 9,000.
          amount: f(9000, 0.6),
          performed_on: f("2026-11-02"),
        },
      ],
    },
  },
  diagnosis_certificate: {
    ...common("2026-11-02", "가상내과의원", 0.94),
    document_type: "diagnosis_certificate",
    fields: {
      diagnosis_name: f("본태성 고혈압", 0.9),
      diagnosed_on: f("2026-11-02"),
      diagnosis_code: absent("masked"),
      // V-01: 1900년 이전 날짜.
      onset_on: f("1899-12-31", 0.4),
      opinion: f("약물 치료 중", 0.8),
      department: f("내과", 0.9),
    },
  },
};

/** 검증 규칙에 일부러 걸리게 넣은 필드(부록 A field_path 형식). 확인 화면 개발·테스트용. */
export const FAKE_ATTENTION: { [K in ExtractableDocumentType]: { path: string; rule: string }[] } = {
  prescription: [
    { path: "items[1].total_days", rule: "V-02" },
    { path: "items[2].times_per_day", rule: "V-02" },
  ],
  pharmacy_receipt: [{ path: "items[1].drug_name", rule: "V-03" }],
  medical_receipt: [{ path: "amounts.total_paid", rule: "V-04" }],
  itemized_bill: [{ path: "lines[1].amount", rule: "V-05" }],
  diagnosis_certificate: [{ path: "onset_on", rule: "V-01" }],
};

/** 서류 유형의 가짜 추출 결과(호출할 때마다 새 복사본). */
export function fakeExtract<K extends ExtractableDocumentType>(documentType: K): Extract<Extraction, { document_type: K }> {
  return structuredClone(FIXTURES[documentType]);
}
