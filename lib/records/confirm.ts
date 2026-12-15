// 확인된 필드 값 → 확정 기록(PRD 8.6 매핑) + 진료과(M-07 결과) + 복약 병합(8.7 MG-1~5) 계획.
// 결정적 순수 함수다. 확인 화면은 미리 보기(진료과 추정, 용법 충돌)에, 서버는 저장 직전 재계산에 같은 함수를 쓴다.
// 저장(시연 저장소·DB confirm_document)은 이 계획을 그대로 적용하고 권한·상태·소속만 다시 검사한다.
import { addDays, daysBetween } from "@/lib/date/kst";
import type { ExtractableDocumentType } from "@/lib/extraction/schema";
import { parseRegimen } from "@/lib/meds/regimen";
import type { DepartmentDecision } from "./departments";

export type RecordType = "visit" | "prescription" | "diagnosis" | "surgery" | "test";
/** 진료비 세부내역서 항목 분류(8.6: 사용자가 고른 항목만 기록). null = 기록하지 않음. */
export type LineChoice = "test" | "surgery" | null;
/** MG-3 용법이 다를 때 사용자 선택: 기존 용법으로 합치기 / 새 서류 용법으로 합치기 / 따로 두기. */
export type MergeDecision = "use_existing" | "use_new" | "separate";

export type RecordTitles = {
  visit: string;
  prescription: string;
  diagnosisCode: (code: string) => string;
};

export type PlannedRecord = {
  key: number;
  record_type: RecordType;
  occurred_on: string;
  institution_name: string | null;
  title: string;
  department_code: string | null;
  department_raw: string | null;
  department_source: DepartmentDecision["source"];
  code_system: "KCD" | null;
  code: string | null;
  /** 이 기록의 근거 필드 경로(DB가 extraction_fields id로 바꾼다). */
  source_field_paths: string[];
};

export type Regimen = {
  dose_per_time: number | null;
  dose_unit: string | null;
  times_per_day: number | null;
  total_days: number | null;
  instructions_raw: string | null;
  /** F-05-R2: M-06 파서가 정한 "필요할 때 먹는 약" 여부. 확정 때 약에 저장하고 일정 확인은 이 값만 믿는다(S4-2). */
  is_prn: boolean;
  course_start: string;
  expected_end_date: string | null;
  /** 새 약은 active·ended. 병합 결과는 사용자가 그만둔 약(stopped_by_user)을 그대로 둔다. */
  status: "active" | "ended" | "stopped_by_user" | "unknown";
};

export type MedicationLine = Regimen & {
  record_key: number;
  item_index: number;
  drug_name_raw: string;
  drug_code: string | null;
  /** 처방전에서 온 약(MG-2 처방전 값 우선). */
  from_prescription: boolean;
};

export type ExistingMedication = {
  id: string;
  source_kind: "document" | "public_record" | "self_report";
  drug_name_raw: string;
  drug_code: string | null;
  dose_per_time: number | null;
  dose_unit: string | null;
  times_per_day: number | null;
  total_days: number | null;
  instructions_raw: string | null;
  course_start: string | null;
  status: "active" | "ended" | "stopped_by_user" | "unknown";
  /** 출처 기록 중 처방전 서류가 있는지. */
  from_prescription: boolean;
};

export type MedicationOp =
  | { op: "insert"; line: MedicationLine; separate_from: string | null }
  | { op: "merge"; medication_id: string; line: MedicationLine; set: Regimen; decision: "auto" | "use_existing" | "use_new" };

export type MergeConflict = {
  item_index: number;
  /** 기존 약과의 충돌이면 그 약 id, 같은 서류 안 두 줄의 충돌이면 null. */
  medication_id: string | null;
  /** 같은 서류 안 앞선 줄 번호(기존 약과의 충돌이면 null). */
  with_item_index: number | null;
  drug_name_raw: string;
  existing: Pick<Regimen, "dose_per_time" | "dose_unit" | "times_per_day">;
  incoming: Pick<Regimen, "dose_per_time" | "dose_unit" | "times_per_day">;
};

export type PlanError = "date_missing" | "drug_name_missing";

export type ConfirmationPlan = {
  records: PlannedRecord[];
  medications: MedicationOp[];
  /** 사용자 선택이 아직 없는 MG-3 충돌. 하나라도 있으면 저장하지 않는다. */
  conflicts: MergeConflict[];
  /** MG-5: 같은 이름의 직접 등록 약(자동 병합하지 않음, 종료 여부는 F-12-R6에서 묻는다). */
  self_report_same_name: string[];
  errors: PlanError[];
};

export type PlanInput = {
  documentType: ExtractableDocumentType | "other";
  /** 확인된 값(field_path → 값). */
  values: Record<string, unknown>;
  /** 명세서 lines[i] 분류. */
  lineChoices?: Record<number, LineChoice>;
  department: DepartmentDecision;
  existing: readonly ExistingMedication[];
  mergeDecisions?: Record<number, MergeDecision>;
  /** KST 오늘(YYYY-MM-DD). */
  today: string;
  titles: RecordTitles;
};

/** MG-1 같은 투약 판정 기준(처방일·조제일 차이). */
export const MERGE_WINDOW_DAYS = 3;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** MG-1: drug_code가 없으면 약 이름을 정규화해 비교한다(전각→반각, 공백 제거, 소문자). */
export function drugKey(m: { drug_code: string | null; drug_name_raw: string }): string {
  return m.drug_code ? `code:${m.drug_code}` : `name:${m.drug_name_raw.normalize("NFKC").replace(/\s+/g, "").toLowerCase()}`;
}

/** F-05-R2: M-06 파서가 PRN으로 보는 용법인지. */
const isPrn = (times_per_day: number | null, total_days: number | null, instructions_raw: string | null) =>
  parseRegimen({ times_per_day, total_days, instructions_raw }).kind === "prn";

function regimen(
  values: Record<string, unknown>,
  prefix: string,
  courseStart: string,
  today: string,
): Regimen {
  const total = num(values[`${prefix}.total_days`]);
  const end = total !== null && total >= 1 ? addDays(courseStart, total - 1) : null;
  return {
    dose_per_time: num(values[`${prefix}.dose_per_time`]),
    dose_unit: str(values[`${prefix}.dose_unit`]),
    times_per_day: num(values[`${prefix}.times_per_day`]),
    total_days: total,
    instructions_raw: str(values[`${prefix}.instructions`]),
    is_prn: isPrn(num(values[`${prefix}.times_per_day`]), total, str(values[`${prefix}.instructions`])),
    course_start: courseStart,
    expected_end_date: end,
    status: end !== null && end < today ? "ended" : "active",
  };
}

const differs = (a: number | null, b: number | null) => a !== null && b !== null && a !== b;
const unitKey = (u: string | null) => (u === null ? null : u.normalize("NFKC").replace(/\s+/g, ""));

/** MG-3: 1회량·1일 횟수가 다르거나, 둘 다 단위가 있는데 단위가 다르면 자동으로 합치지 않는다. */
function regimenConflict(a: Pick<Regimen, "dose_per_time" | "dose_unit" | "times_per_day">, b: typeof a): boolean {
  const ua = unitKey(a.dose_unit);
  const ub = unitKey(b.dose_unit);
  return differs(a.dose_per_time, b.dose_per_time) || differs(a.times_per_day, b.times_per_day) || (ua !== null && ub !== null && ua !== ub);
}

/** 병합 결과 용법. preferIncoming이면 새 값(값이 있는 칸)으로 덮고, 아니면 기존 값의 빈 칸만 채운다. 사용자가 그만둔 약은 상태를 되살리지 않는다. */
function mergedRegimen(existing: ExistingMedication, line: MedicationLine, preferIncoming: boolean, today: string): Regimen {
  const pick = <K extends keyof Regimen>(k: K, old: Regimen[K] | null) =>
    (preferIncoming ? (line[k] ?? old) : (old ?? line[k])) as Regimen[K];
  const course_start = preferIncoming ? line.course_start : (existing.course_start ?? line.course_start);
  const total_days = pick("total_days", existing.total_days);
  const end = total_days !== null && total_days >= 1 ? addDays(course_start, total_days - 1) : null;
  return {
    dose_per_time: pick("dose_per_time", existing.dose_per_time),
    dose_unit: pick("dose_unit", existing.dose_unit),
    times_per_day: pick("times_per_day", existing.times_per_day),
    total_days,
    instructions_raw: pick("instructions_raw", existing.instructions_raw),
    is_prn: isPrn(pick("times_per_day", existing.times_per_day), total_days, pick("instructions_raw", existing.instructions_raw)),
    course_start,
    expected_end_date: end,
    status: existing.status === "stopped_by_user" ? "stopped_by_user" : end !== null && end < today ? "ended" : "active",
  };
}

const REGIMEN_KEYS = ["dose_per_time", "dose_unit", "times_per_day", "total_days", "instructions_raw", "is_prn", "expected_end_date", "status"] as const;

/** 8.7 MG-1~5: 새 약 행마다 기존 약(그리고 이 서류에서 앞서 나온 같은 약)과 합칠지 정한다. */
export function planMedicationMerge(
  lines: readonly MedicationLine[],
  existing: readonly ExistingMedication[],
  decisions: Record<number, MergeDecision>,
  today: string,
): Pick<ConfirmationPlan, "medications" | "conflicts" | "self_report_same_name"> {
  const medications: MedicationOp[] = [];
  const conflicts: MergeConflict[] = [];
  const selfReport = new Set<string>();
  /** 이 서류에서 이미 계획한 약(같은 약이 두 줄이면 MG-3 판정에 쓴다). */
  const planned = new Map<string, { op: MedicationOp; target: ExistingMedication | null }>();
  for (const line of lines) {
    const key = drugKey(line);
    // MG-5: 직접 등록 약은 자동 병합하지 않는다.
    for (const m of existing) if (m.source_kind === "self_report" && drugKey(m) === key) selfReport.add(m.drug_name_raw);

    const earlier = planned.get(key);
    if (earlier) {
      const prev = earlier.op.op === "merge" ? earlier.op.set : earlier.op.line;
      if (!regimenConflict(prev, line)) continue; // 같은 약·같은 용법 두 줄: 한 번만 반영
      const decision = decisions[line.item_index];
      if (!decision) {
        conflicts.push({
          item_index: line.item_index,
          medication_id: null,
          with_item_index: earlier.op.line.item_index,
          drug_name_raw: line.drug_name_raw,
          existing: { dose_per_time: prev.dose_per_time, dose_unit: prev.dose_unit, times_per_day: prev.times_per_day },
          incoming: { dose_per_time: line.dose_per_time, dose_unit: line.dose_unit, times_per_day: line.times_per_day },
        });
      } else if (decision === "separate") {
        medications.push({ op: "insert", line, separate_from: null });
      } else if (decision === "use_new") {
        if (earlier.op.op === "merge" && earlier.target) earlier.op.set = mergedRegimen(earlier.target, line, true, today);
        else for (const k of REGIMEN_KEYS) (earlier.op.line as Record<string, unknown>)[k] = line[k];
      }
      continue;
    }

    const candidates = existing
      .filter((m) => m.source_kind === "document" && m.course_start !== null && drugKey(m) === key)
      .map((m) => ({ m, gap: Math.abs(daysBetween(m.course_start as string, line.course_start)) }))
      .filter((c) => c.gap <= MERGE_WINDOW_DAYS)
      .sort((a, b) => a.gap - b.gap);
    const target = candidates[0]?.m;
    let op: MedicationOp | null = null;
    if (!target) {
      op = { op: "insert", line, separate_from: null };
    } else if (!regimenConflict(target, line)) {
      // MG-2: 처방전 값을 우선한다(기존이 약봉투뿐이고 새 것이 처방전이면 새 값으로 덮음).
      const preferIncoming = line.from_prescription && !target.from_prescription;
      op = { op: "merge", medication_id: target.id, line, set: mergedRegimen(target, line, preferIncoming, today), decision: "auto" };
    } else {
      const decision = decisions[line.item_index];
      if (!decision) {
        conflicts.push({
          item_index: line.item_index,
          medication_id: target.id,
          with_item_index: null,
          drug_name_raw: line.drug_name_raw,
          existing: { dose_per_time: target.dose_per_time, dose_unit: target.dose_unit, times_per_day: target.times_per_day },
          incoming: { dose_per_time: line.dose_per_time, dose_unit: line.dose_unit, times_per_day: line.times_per_day },
        });
      } else if (decision === "separate") {
        op = { op: "insert", line, separate_from: target.id };
      } else {
        op = { op: "merge", medication_id: target.id, line, set: mergedRegimen(target, line, decision === "use_new", today), decision };
      }
    }
    if (op) {
      medications.push(op);
      planned.set(key, { op, target: op.op === "merge" ? (target ?? null) : null });
    }
  }
  return { medications, conflicts, self_report_same_name: [...selfReport] };
}

/** 8.6 매핑 + M-07 + 8.7을 합친 확인 저장 계획. */
export function planConfirmation(input: PlanInput): ConfirmationPlan {
  const { values: v, department: dept, today, titles } = input;
  const records: PlannedRecord[] = [];
  const lines: MedicationLine[] = [];
  const errors = new Set<PlanError>();
  const institution = str(v.institution);
  const issued = str(v.issued_at);
  const base = (key: number, type: RecordType, date: string, title: string, paths: string[]): PlannedRecord => ({
    key,
    record_type: type,
    occurred_on: date,
    institution_name: institution,
    title,
    department_code: dept.code,
    department_raw: dept.raw,
    department_source: dept.source,
    code_system: null,
    code: null,
    source_field_paths: paths,
  });
  const itemCount = (prefix: "items" | "lines") => {
    let n = 0;
    for (const p of Object.keys(v)) {
      const m = new RegExp(`^${prefix}\\[(\\d+)\\]\\.`).exec(p);
      if (m) n = Math.max(n, Number(m[1]) + 1);
    }
    return n;
  };

  switch (input.documentType) {
    case "medical_receipt": {
      const date = str(v.visit_start) ?? issued;
      if (!date) errors.add("date_missing");
      else records.push(base(0, "visit", date, titles.visit, ["visit_start", "institution", "department"]));
      break;
    }
    case "itemized_bill": {
      const n = itemCount("lines");
      for (let i = 0; i < n; i += 1) {
        const choice = input.lineChoices?.[i] ?? null;
        if (!choice) continue;
        const date = str(v[`lines[${i}].performed_on`]) ?? issued;
        if (!date) {
          errors.add("date_missing");
          continue;
        }
        const r = base(records.length, choice, date, str(v[`lines[${i}].item_name`]) ?? "", [`lines[${i}].item_name`, `lines[${i}].performed_on`]);
        r.code = str(v[`lines[${i}].code`]);
        records.push(r);
      }
      break;
    }
    case "prescription":
    case "pharmacy_receipt": {
      const isRx = input.documentType === "prescription";
      const date = str(v[isRx ? "prescribed_on" : "dispensed_on"]) ?? issued;
      if (!date) {
        errors.add("date_missing");
        break;
      }
      records.push(base(0, "prescription", date, titles.prescription, [isRx ? "prescribed_on" : "dispensed_on", "institution"]));
      const code = isRx ? str(v.diagnosis_code) : null;
      if (code) {
        const r = base(1, "diagnosis", date, titles.diagnosisCode(code), ["diagnosis_code"]);
        r.code_system = "KCD";
        r.code = code;
        records.push(r);
      }
      const n = itemCount("items");
      for (let i = 0; i < n; i += 1) {
        const name = str(v[`items[${i}].drug_name`]);
        if (!name) {
          errors.add("drug_name_missing");
          continue;
        }
        lines.push({
          ...regimen(v, `items[${i}]`, date, today),
          record_key: 0,
          item_index: i,
          drug_name_raw: name,
          drug_code: null,
          from_prescription: isRx,
        });
      }
      break;
    }
    case "diagnosis_certificate": {
      const date = str(v.diagnosed_on) ?? issued;
      if (!date) {
        errors.add("date_missing");
        break;
      }
      const code = str(v.diagnosis_code);
      const r = base(0, "diagnosis", date, str(v.diagnosis_name) ?? (code ? titles.diagnosisCode(code) : ""), ["diagnosis_name", "diagnosed_on"]);
      if (code) {
        r.code_system = "KCD";
        r.code = code;
      }
      records.push(r);
      // 8.6 "수술명이 있으면 surgery": 부록 A 1.3.0 진단서 필드에 수술명이 없어 만들지 않는다(이월).
      break;
    }
    case "other":
      // 8.6: 추출하지 않고 마스킹본만 보관한다.
      break;
  }

  const merge = planMedicationMerge(lines, input.existing, input.mergeDecisions ?? {}, today);
  return { records, ...merge, errors: [...errors] };
}
