// M-04 규칙 검증(PRD 8.10 V-01~V-05)과 저장할 필드 행 만들기(8.2 extraction_fields, 8.3 위험 등급, F-01-R5).
// 결정적 순수 함수다. V-06(중복 서류)은 DB를 봐야 하므로 finish_extraction이 계산하고, V-07은 Q-32 결론 전까지 실행하지 않는다.
import { isValidDate, kstDate } from "@/lib/date/kst";
import type { Extraction } from "./schema";

export type RiskTier = "critical" | "standard";
export type ValidationStatus = "pass" | "fail" | "not_applicable";
export type RuleId = "V-01" | "V-02" | "V-03" | "V-04" | "V-05";
type StoredAbsentReason = "not_on_document" | "unreadable" | "masked";

/** extraction_fields 1행(값은 value_json). field_path 예: items[0].drug_name, amounts.total_paid, issued_at */
export type FieldRow = {
  field_path: string;
  value_json: unknown;
  absent_reason: StoredAbsentReason | null;
  confidence: number;
  risk_tier: RiskTier;
  validation_status: ValidationStatus;
  needs_attention: boolean;
  source_page: number;
  bbox: [number, number, number, number] | null;
};

export type ValidationReport = {
  /** 규칙에 걸린 필드(경로와 규칙 ID만, 값 없음). */
  failed: { path: string; rule: RuleId }[];
  /** 실행한 규칙. V-06은 DB가 더하고, V-07은 실행하지 않는다. */
  rules_run: RuleId[];
};

/** critical 필드(8.3): 약품명, 1회량·단위, 1일 횟수, 총 투약일수, 용법, 처방일·조제일, 진단명, 진단일 + 부록 A의 진료 시작일. */
const CRITICAL_LEAVES = new Set([
  "drug_name",
  "dose_per_time",
  "dose_unit",
  "times_per_day",
  "total_days",
  "instructions",
  "prescribed_on",
  "dispensed_on",
  "diagnosis_name",
  "diagnosed_on",
  "visit_start",
]);

/** 8.3 critical 필드인지(경로의 마지막 이름 기준). */
export function isCriticalPath(path: string): boolean {
  return CRITICAL_LEAVES.has(leafOf(path));
}

const DATE_LEAVES = new Set([
  "issued_at",
  "prescribed_on",
  "dispensed_on",
  "visit_start",
  "visit_end",
  "performed_on",
  "diagnosed_on",
  "onset_on",
]);

/** critical 필드의 모델 자가 신뢰도가 이보다 낮으면 확인 필요로 표시한다(confidence는 보조 입력, M-01 "신뢰도"). */
export const ATTENTION_CONFIDENCE = 0.8;
/** V-04·V-05 금액 허용 오차(원). */
export const AMOUNT_TOLERANCE_WON = 10;
/** V-02 총 투약일수 상한(장기 처방 상한은 Q-28, 넘으면 차단 없이 경고). */
export const MAX_TOTAL_DAYS = 180;

type RawField = {
  value: unknown;
  confidence: number;
  source: { page: number; bbox: number[] | null };
  absent_reason?: string;
};

const isField = (v: unknown): v is RawField =>
  v !== null && typeof v === "object" && "confidence" in v && "source" in v && "value" in v;

const leafOf = (path: string) => path.slice(path.lastIndexOf(".") + 1).replace(/\[\d+\]$/, "");

/** 공통 메타 + fields 아래 모든 필드를 경로와 함께 펼친다(fields. 접두는 붙이지 않는다). */
export function flattenFields(extraction: Extraction): { path: string; field: RawField }[] {
  const out: { path: string; field: RawField }[] = [];
  const walk = (node: unknown, path: string) => {
    if (isField(node)) {
      out.push({ path, field: node });
    } else if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, `${path}[${i}]`));
    } else if (node !== null && typeof node === "object") {
      for (const [k, child] of Object.entries(node)) walk(child, path ? `${path}.${k}` : k);
    }
  };
  walk({ issued_at: extraction.issued_at, institution: extraction.institution, patient_name: extraction.patient_name }, "");
  walk(extraction.fields, "");
  return out;
}

/** 규칙 실행. today는 KST 날짜(YYYY-MM-DD). 걸린 필드 경로 → 규칙, 규칙이 적용된(통과 포함) 경로 집합. */
export function runRules(extraction: Extraction, today: string): { failed: Map<string, RuleId>; checked: Set<string> } {
  const failed = new Map<string, RuleId>();
  const checked = new Set<string>();
  const fail = (path: string, rule: RuleId) => {
    checked.add(path);
    if (!failed.has(path)) failed.set(path, rule);
  };
  const pass = (path: string) => checked.add(path);
  const num = (f: RawField | undefined) => (typeof f?.value === "number" ? f.value : null);

  // V-01 모든 날짜: ISO 형식, 미래 아님, 1900년 이후
  for (const { path, field } of flattenFields(extraction)) {
    if (!DATE_LEAVES.has(leafOf(path)) || field.value === null) continue;
    const v = String(field.value);
    if (!isValidDate(v) || v > today || v < "1900-01-01") fail(path, "V-01");
    else pass(path);
  }

  const doc = extraction;
  if (doc.document_type === "prescription" || doc.document_type === "pharmacy_receipt") {
    const items = doc.fields.items as Record<string, RawField>[];
    // V-02 1회량 > 0, 1일 횟수 1~6, 총 투약일수 1~180
    const ranges: [key: string, ok: (n: number) => boolean][] = [
      ["dose_per_time", (n) => n > 0],
      ["times_per_day", (n) => n >= 1 && n <= 6],
      ["total_days", (n) => n >= 1 && n <= MAX_TOTAL_DAYS],
    ];
    items.forEach((item, i) => {
      for (const [key, ok] of ranges) {
        const n = num(item[key]);
        if (n === null) continue;
        const path = `items[${i}].${key}`;
        if (ok(n)) pass(path);
        else fail(path, "V-02");
      }
    });
    // V-03 약 이름: 비어 있지 않음, 같은 서류 안 중복 행 없음(두 번째부터 표시)
    const seen = new Set<string>();
    items.forEach((item, i) => {
      const path = `items[${i}].drug_name`;
      const name = typeof item.drug_name.value === "string" ? item.drug_name.value.replace(/\s+/g, "").toLowerCase() : "";
      if (name === "" || seen.has(name)) fail(path, "V-03");
      else pass(path);
      if (name !== "") seen.add(name);
    });
  }

  if (doc.document_type === "medical_receipt" && doc.fields.amounts) {
    // V-04 급여 본인부담 + 비급여 = 납부 총액(±10원)
    const a = doc.fields.amounts;
    const cov = num(a.covered_patient_share);
    const non = num(a.non_covered);
    const total = num(a.total_paid);
    if (cov !== null && non !== null && total !== null) {
      if (Math.abs(cov + non - total) > AMOUNT_TOLERANCE_WON) fail("amounts.total_paid", "V-04");
      else pass("amounts.total_paid");
    }
  }

  if (doc.document_type === "itemized_bill") {
    // V-05 단가 × 횟수 × 일수 ≈ 금액(±10원)
    doc.fields.lines.forEach((line, i) => {
      const [u, c, d, amt] = [num(line.unit_price), num(line.count), num(line.days), num(line.amount)];
      if (u === null || c === null || d === null || amt === null) return;
      if (Math.abs(u * c * d - amt) > AMOUNT_TOLERANCE_WON) fail(`lines[${i}].amount`, "V-05");
      else pass(`lines[${i}].amount`);
    });
  }

  return { failed, checked };
}

/**
 * 저장할 필드 행과 검증 보고서. patient_name처럼 추출하지 않은 필드(not_extracted)는 저장하지 않는다(Q-32).
 * needs_attention = 규칙 실패 또는 (critical이고 값이 없거나 confidence가 낮음).
 */
export function buildFieldRows(extraction: Extraction, now: Date = new Date()): { rows: FieldRow[]; report: ValidationReport } {
  const { failed, checked } = runRules(extraction, kstDate(now));
  const rows: FieldRow[] = [];
  for (const { path, field } of flattenFields(extraction)) {
    if (field.absent_reason === "not_extracted") continue;
    const risk: RiskTier = CRITICAL_LEAVES.has(leafOf(path)) ? "critical" : "standard";
    const status: ValidationStatus = failed.has(path) ? "fail" : checked.has(path) ? "pass" : "not_applicable";
    const lowConfidence = field.value === null || field.confidence < ATTENTION_CONFIDENCE;
    const bbox = field.source.bbox;
    rows.push({
      field_path: path,
      value_json: field.value,
      absent_reason: (field.absent_reason as StoredAbsentReason | undefined) ?? null,
      confidence: Math.round(field.confidence * 100) / 100,
      risk_tier: risk,
      validation_status: status,
      needs_attention: status === "fail" || (risk === "critical" && lowConfidence),
      source_page: field.source.page,
      bbox: bbox && bbox.length === 4 ? (bbox as [number, number, number, number]) : null,
    });
  }
  return {
    rows,
    report: {
      failed: [...failed].map(([path, rule]) => ({ path, rule })),
      rules_run: ["V-01", "V-02", "V-03", "V-04", "V-05"],
    },
  };
}

/**
 * V-06(F-01-R8, AC-F01-22): 같은 프로필·기관·발행일·유형으로 확정된 다른 서류. DB에서는 finish_extraction이 같은 조건으로 계산한다.
 * 시연 화면처럼 이미 목록을 가진 곳에서 쓴다.
 */
export function findDuplicateDocument<
  D extends { id: string; status: string; document_type: string | null; issued_at: string | null; institution_name: string | null },
>(docs: readonly D[], key: { id?: string; document_type: string; issued_at: string | null; institution_name: string | null }): D | null {
  if (!key.issued_at || !key.institution_name) return null;
  return (
    docs.find(
      (d) =>
        d.id !== key.id &&
        d.status === "confirmed" &&
        d.document_type === key.document_type &&
        d.issued_at === key.issued_at &&
        d.institution_name === key.institution_name,
    ) ?? null
  );
}

// ── 확인 화면 규칙(F-01-R6, AC-F01-3·4). 화면은 이 함수로만 버튼 상태를 정한다. ──

/** 약 1행 단위: items[i]로 시작하는 필드. 나머지는 서류 단위(i = null). */
export function itemIndexOf(path: string): number | null {
  const m = /^items\[(\d+)\]\./.exec(path);
  return m ? Number(m[1]) : null;
}

/** 확인 단위에서 따로 "값이 맞아요"를 눌러야 하는 필드(needs_attention이고 아직 확인 안 함). */
export function pendingChecks(rows: readonly FieldRow[], checked: ReadonlySet<string>): FieldRow[] {
  return rows.filter((r) => r.needs_attention && !checked.has(r.field_path));
}

/** AC-F01-4: 검증 실패 critical 필드(그리고 확인 필요 필드)가 남아 있으면 확인 버튼을 끈다. */
export function canConfirmUnit(rows: readonly FieldRow[], checked: ReadonlySet<string>): boolean {
  return pendingChecks(rows, checked).length === 0;
}
