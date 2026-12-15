// 확인 화면 제출 → 저장 계획. 화면(미리 보기)과 서버(저장 직전 재계산)가 같은 함수를 쓴다.
// 서버는 화면이 보낸 계획을 믿지 않고, 저장된 필드 행 + 사용자가 고친 입력·확인 표시·선택만 받아 여기서 다시 만든다.
import type { HealthRecord, Medication } from "@/lib/data/types";
import { itemCount, parseFieldInput, rowsToExtraction } from "@/lib/extraction/fields";
import type { ExtractableDocumentType } from "@/lib/extraction/schema";
import { buildFieldRows, type FieldRow } from "@/lib/extraction/validate";
import { kstDate } from "@/lib/date/kst";
import {
  type ConfirmationPlan,
  type ExistingMedication,
  type LineChoice,
  type MergeDecision,
  planConfirmation,
  type RecordTitles,
} from "./confirm";
import { applyUserDepartment, type DepartmentDecision, resolveDepartment, type SameDayVisit } from "./departments";

export type ReviewSubmission = {
  document_id: string;
  extraction_id: string;
  /** 고친 칸의 입력 문자열(field_path → 입력). 빈 문자열 = 서류에 없음. */
  edits: Record<string, string>;
  /** "값이 맞아요"를 누른 칸. */
  checked: string[];
  line_choices: Record<number, LineChoice>;
  /** 사용자가 고른 진료과 코드. undefined면 M-07 기본값을 그대로 쓴다. null = 미분류. */
  department_code?: string | null;
  merge_decisions: Record<number, MergeDecision>;
};

export type ReviewErrorCode = "invalid_input" | "unchecked" | "conflicts" | "date_missing" | "drug_name_missing";

/** 기록 날짜로 쓰는 필드(진료과 ② 같은 날 판정에도 쓴다). */
export function primaryDate(documentType: ExtractableDocumentType | "other", values: Record<string, unknown>): string | null {
  const key =
    documentType === "prescription"
      ? "prescribed_on"
      : documentType === "pharmacy_receipt"
        ? "dispensed_on"
        : documentType === "medical_receipt"
          ? "visit_start"
          : documentType === "diagnosis_certificate"
            ? "diagnosed_on"
            : "issued_at";
  const v = values[key] ?? values.issued_at;
  return typeof v === "string" && v ? v : null;
}

/** 고친 값을 반영한 값 표와 다시 계산한 필드 행(M-04). 숫자 칸에 숫자가 아니면 invalid_input. */
export function deriveReview(
  documentType: ExtractableDocumentType,
  rows: readonly FieldRow[],
  edits: Record<string, string>,
  now: Date,
): { ok: true; values: Record<string, unknown>; rows: FieldRow[]; edited: Set<string> } | { ok: false; code: "invalid_input" } {
  const overrides: Record<string, unknown> = {};
  const known = new Set(rows.map((r) => r.field_path));
  for (const [path, input] of Object.entries(edits)) {
    if (!known.has(path)) return { ok: false, code: "invalid_input" };
    const parsed = parseFieldInput(path, input);
    if (!parsed.ok) return { ok: false, code: "invalid_input" };
    overrides[path] = parsed.value;
  }
  const values: Record<string, unknown> = {};
  for (const r of rows) values[r.field_path] = r.field_path in overrides ? overrides[r.field_path] : r.value_json;
  const extraction = rowsToExtraction(documentType, rows, overrides);
  let next: FieldRow[] = rows.map((r) => (r.field_path in overrides ? { ...r, value_json: overrides[r.field_path], confidence: 1 } : r));
  if (extraction) {
    const recomputed = new Map(buildFieldRows(extraction, now).rows.map((r) => [r.field_path, r]));
    next = next.map((r) => {
      const x = recomputed.get(r.field_path);
      return x ? { ...r, value_json: x.value_json, validation_status: x.validation_status, needs_attention: x.needs_attention } : r;
    });
  }
  return { ok: true, values, rows: next, edited: new Set(Object.keys(overrides)) };
}

export function existingMedications(medications: readonly Medication[], prescriptionBacked: Record<string, boolean>): ExistingMedication[] {
  return medications.map((m) => ({
    id: m.id,
    source_kind: m.source_kind,
    drug_name_raw: m.drug_name_raw,
    drug_code: m.drug_code ?? null,
    dose_per_time: m.dose_per_time,
    dose_unit: m.dose_unit,
    times_per_day: m.times_per_day,
    total_days: m.total_days,
    instructions_raw: m.instructions_raw,
    course_start: m.course_start,
    status: m.status,
    from_prescription: prescriptionBacked[m.id] ?? false,
  }));
}

export function visitsOf(records: readonly HealthRecord[]): SameDayVisit[] {
  return records.map((r) => ({
    record_type: r.record_type,
    user_confirmed: r.user_confirmed,
    occurred_on: r.occurred_on,
    institution_name: r.institution_name,
    department_code: r.department_code ?? null,
  }));
}

export type ReviewContext = {
  documentType: ExtractableDocumentType;
  rows: readonly FieldRow[];
  medications: readonly ExistingMedication[];
  visits: readonly SameDayVisit[];
  now: Date;
  titles: RecordTitles;
};

/** 진료과 기본값(M-07)과 사용자 선택 적용. */
export function departmentFor(
  documentType: ExtractableDocumentType,
  values: Record<string, unknown>,
  visits: readonly SameDayVisit[],
  chosen: string | null | undefined,
): DepartmentDecision {
  const base = resolveDepartment({
    printed: typeof values.department === "string" ? values.department : null,
    institution: typeof values.institution === "string" ? values.institution : null,
    date: primaryDate(documentType, values),
    visits,
  });
  return chosen === undefined ? base : applyUserDepartment(base, chosen);
}

const LINE_CHOICES = new Set(["test", "surgery"]);
const MERGE_DECISIONS = new Set(["use_existing", "use_new", "separate"]);
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 화면이 보낸 선택값 검사: 명세서 항목 분류는 test·surgery·null(명세서의 있는 줄만), 병합 선택은 세 가지만. */
export function validSelections(
  documentType: ExtractableDocumentType,
  rows: readonly FieldRow[],
  lineChoices: unknown,
  mergeDecisions: unknown,
): boolean {
  if (!isPlainObject(lineChoices) || !isPlainObject(mergeDecisions)) return false;
  const lines = documentType === "itemized_bill" ? itemCount(documentType, rows) : 0;
  for (const [k, v] of Object.entries(lineChoices)) {
    if (!/^\d+$/.test(k)) return false;
    if (v === null) continue;
    if (typeof v !== "string" || !LINE_CHOICES.has(v) || Number(k) >= lines) return false;
  }
  for (const [k, v] of Object.entries(mergeDecisions)) {
    if (!/^\d+$/.test(k) || typeof v !== "string" || !MERGE_DECISIONS.has(v)) return false;
  }
  return true;
}

/** 제출 → 저장 계획. 확인하지 않은 ⚠ 칸, 용법 충돌, 날짜·약품명 누락이 있으면 오류 코드. */
export function planFromSubmission(
  ctx: ReviewContext,
  submission: Pick<ReviewSubmission, "edits" | "checked" | "line_choices" | "department_code" | "merge_decisions">,
): { ok: true; values: Record<string, unknown>; plan: ConfirmationPlan } | { ok: false; code: ReviewErrorCode; plan?: ConfirmationPlan } {
  if (!isPlainObject(submission.edits) || !Array.isArray(submission.checked)) return { ok: false, code: "invalid_input" };
  if (!validSelections(ctx.documentType, ctx.rows, submission.line_choices, submission.merge_decisions)) {
    return { ok: false, code: "invalid_input" };
  }
  if (Object.values(submission.edits).some((v) => typeof v !== "string")) return { ok: false, code: "invalid_input" };
  const derived = deriveReview(ctx.documentType, ctx.rows, submission.edits, ctx.now);
  if (!derived.ok) return derived;
  const checked = new Set(submission.checked);
  if (derived.rows.some((r) => r.needs_attention && !checked.has(r.field_path) && !derived.edited.has(r.field_path))) {
    return { ok: false, code: "unchecked" };
  }
  let department: DepartmentDecision;
  try {
    department = departmentFor(ctx.documentType, derived.values, ctx.visits, submission.department_code);
  } catch {
    return { ok: false, code: "invalid_input" };
  }
  const plan = planConfirmation({
    documentType: ctx.documentType,
    values: derived.values,
    lineChoices: submission.line_choices,
    department,
    existing: ctx.medications,
    mergeDecisions: submission.merge_decisions,
    today: kstDate(ctx.now),
    titles: ctx.titles,
  });
  if (plan.errors.length > 0) return { ok: false, code: plan.errors[0], plan };
  if (plan.conflicts.length > 0) return { ok: false, code: "conflicts", plan };
  return { ok: true, values: derived.values, plan };
}
