// 서류 유형별 필드 목록(부록 A, lib/extraction/schema.ts와 같은 모양)과 필드 행 ↔ 추출 객체 변환.
// 확인 화면(값 고치기 뒤 M-04 다시 계산)과 수동 입력(같은 스키마, F-01-R7)이 같이 쓴다. 순수 함수만 둔다.
import { EXTRACTION_SCHEMA_VERSION, type ExtractableDocumentType, type Extraction, extractionSchema } from "./schema";
import { buildFieldRows, type FieldRow, isCriticalPath } from "./validate";

export type FieldKind = "date" | "text" | "number" | "int" | "money";

export type TypeTemplate = {
  /** 서류 단위 필드 경로(공통 issued_at·institution 포함). */
  docFields: string[];
  /** 반복 행 배열 이름(약 행 items, 명세서 lines). */
  itemKey: "items" | "lines" | null;
  itemFields: string[];
};

export const TYPE_TEMPLATES: Record<ExtractableDocumentType, TypeTemplate> = {
  prescription: {
    docFields: ["prescribed_on", "institution", "issued_at", "department", "diagnosis_code"],
    itemKey: "items",
    itemFields: ["drug_name", "dose_per_time", "dose_unit", "times_per_day", "total_days", "instructions"],
  },
  pharmacy_receipt: {
    docFields: ["dispensed_on", "institution", "issued_at"],
    itemKey: "items",
    itemFields: ["drug_name", "instructions", "total_days"],
  },
  medical_receipt: {
    docFields: [
      "visit_start",
      "institution",
      "issued_at",
      "visit_end",
      "department",
      "patient_category",
      "amounts.covered_patient_share",
      "amounts.non_covered",
      "amounts.total_paid",
    ],
    itemKey: null,
    itemFields: [],
  },
  itemized_bill: {
    docFields: ["issued_at", "institution"],
    itemKey: "lines",
    itemFields: ["item_name", "performed_on", "code", "unit_price", "count", "days", "amount"],
  },
  diagnosis_certificate: {
    docFields: ["diagnosis_name", "diagnosed_on", "institution", "issued_at", "diagnosis_code", "onset_on", "department", "opinion"],
    itemKey: null,
    itemFields: [],
  },
};

const KINDS: Record<string, FieldKind> = {
  issued_at: "date",
  prescribed_on: "date",
  dispensed_on: "date",
  visit_start: "date",
  visit_end: "date",
  performed_on: "date",
  diagnosed_on: "date",
  onset_on: "date",
  dose_per_time: "number",
  count: "number",
  times_per_day: "int",
  total_days: "int",
  days: "int",
  unit_price: "money",
  amount: "money",
  covered_patient_share: "money",
  non_covered: "money",
  total_paid: "money",
};

const leaf = (path: string) => path.slice(path.lastIndexOf(".") + 1).replace(/\[\d+\]$/, "");

export function fieldKind(path: string): FieldKind {
  return KINDS[leaf(path)] ?? "text";
}

/** 필드 경로의 마지막 이름(items[0].drug_name → drug_name). 화면 이름표에 쓴다. */
export function fieldLeaf(path: string): string {
  return leaf(path);
}

/** 확인 단위 키: items[0] / lines[2] / doc. */
export function unitOf(path: string): string {
  const m = /^((?:items|lines)\[\d+\])\./.exec(path);
  return m ? m[1] : "doc";
}

/** 문자열 입력을 필드 종류에 맞는 값으로. 빈 칸은 null. 잘못된 숫자는 null이 아니라 오류로 돌려준다. */
export function parseFieldInput(path: string, input: string): { ok: true; value: string | number | null } | { ok: false } {
  const s = input.trim();
  if (s === "") return { ok: true, value: null };
  const kind = fieldKind(path);
  if (kind === "text" || kind === "date") return { ok: true, value: s };
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return { ok: false };
  if ((kind === "int" || kind === "money") && !Number.isInteger(n)) return { ok: false };
  return { ok: true, value: n };
}

/** 필드 행 묶음의 저장 값(confirmed_value_json이 있으면 그것, 아니면 value_json). */
export type FieldValues = Record<string, unknown>;

export type ExtractionLikeRow = Pick<FieldRow, "field_path" | "value_json" | "confidence" | "source_page" | "absent_reason">;

function setPath(root: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".").flatMap((p) => {
    const m = /^(\w+)\[(\d+)\]$/.exec(p);
    return m ? [m[1], Number(m[2])] : [p];
  });
  let node: Record<string | number, unknown> = root;
  parts.forEach((key, i) => {
    if (i === parts.length - 1) {
      node[key] = value;
      return;
    }
    const nextIsIndex = typeof parts[i + 1] === "number";
    node[key] ??= nextIsIndex ? [] : {};
    node = node[key] as Record<string | number, unknown>;
  });
}

const field = (value: unknown, confidence: number, page: number, absent: string | null) => ({
  value: value ?? null,
  confidence,
  source: { page, bbox: null },
  ...(value === null || value === undefined ? { absent_reason: absent ?? "not_on_document" } : {}),
});

/**
 * 필드 행(+ 고친 값)으로 추출 객체를 다시 만든다. 템플릿의 필수 필드가 행에 없으면 "서류에 없음"으로 채운다.
 * 결과는 strict 스키마로 검사해 돌려준다(실패하면 null).
 */
export function rowsToExtraction(
  documentType: ExtractableDocumentType,
  rows: readonly ExtractionLikeRow[],
  overrides: FieldValues = {},
): Extraction | null {
  const t = TYPE_TEMPLATES[documentType];
  const byPath = new Map(rows.map((r) => [r.field_path, r]));
  const firstPage = rows[0]?.source_page ?? 1;
  const valueOf = (path: string) => (path in overrides ? overrides[path] : byPath.get(path)?.value_json);
  const make = (path: string) => {
    const r = byPath.get(path);
    const edited = path in overrides;
    return field(valueOf(path), edited ? 1 : (r?.confidence ?? 1), r?.source_page ?? firstPage, edited ? null : (r?.absent_reason ?? null));
  };

  const fields: Record<string, unknown> = {};
  const common: Record<string, unknown> = {};
  for (const path of t.docFields) {
    if (path === "issued_at" || path === "institution") common[path] = make(path);
    else setPath(fields, path, make(path));
  }
  if (t.itemKey) {
    const count = itemCount(documentType, rows);
    for (let i = 0; i < count; i += 1) {
      for (const f of t.itemFields) setPath(fields, `${t.itemKey}[${i}].${f}`, make(`${t.itemKey}[${i}].${f}`));
    }
  }
  const candidate = {
    schema_version: EXTRACTION_SCHEMA_VERSION,
    document_type: documentType,
    document_type_confidence: 1,
    issued_at: common.issued_at,
    institution: common.institution,
    patient_name: { value: null, confidence: 0, source: { page: firstPage, bbox: null }, absent_reason: "not_extracted" },
    user_confirmed: false,
    fields,
  };
  const parsed = extractionSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** 반복 행 수(행 경로의 가장 큰 번호 + 1, 최소 1). */
export function itemCount(documentType: ExtractableDocumentType, rows: readonly { field_path: string }[]): number {
  const key = TYPE_TEMPLATES[documentType].itemKey;
  if (!key) return 0;
  let max = -1;
  const re = new RegExp(`^${key}\\[(\\d+)\\]\\.`);
  for (const r of rows) {
    const m = re.exec(r.field_path);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return Math.max(max + 1, 1);
}

/** 수동 입력 화면: 처음에 보일 칸(critical)과 "더 입력하기"로 펼칠 칸. 공통 기관(institution)은 앞에 둔다. */
export function manualFieldGroups(documentType: ExtractableDocumentType, items: number) {
  const t = TYPE_TEMPLATES[documentType];
  const paths = [...t.docFields];
  if (t.itemKey) {
    for (let i = 0; i < items; i += 1) for (const f of t.itemFields) paths.push(`${t.itemKey}[${i}].${f}`);
  }
  const primary = paths.filter((p) => isCriticalPath(p) || p === "institution" || leaf(p) === "item_name");
  const more = paths.filter((p) => !primary.includes(p));
  return { primary, more };
}

/**
 * 수동 입력 값 → 저장할 필드 행(M-04를 서버에서 다시 계산, S2-1 이월). 사람이 넣은 값이라 confidence 1.
 * 값이 없는 칸은 "서류에 없음"(not_on_document). 스키마에 맞지 않으면 null.
 */
export function manualRows(
  documentType: ExtractableDocumentType,
  values: FieldValues,
  items: number,
  sourcePage: number,
  now: Date = new Date(),
): FieldRow[] | null {
  const t = TYPE_TEMPLATES[documentType];
  const rows: ExtractionLikeRow[] = [];
  const add = (path: string) =>
    rows.push({ field_path: path, value_json: values[path] ?? null, confidence: 1, source_page: sourcePage, absent_reason: null });
  t.docFields.forEach(add);
  if (t.itemKey) for (let i = 0; i < Math.max(items, 1); i += 1) for (const f of t.itemFields) add(`${t.itemKey}[${i}].${f}`);
  const extraction = rowsToExtraction(documentType, rows);
  if (!extraction) return null;
  return buildFieldRows(extraction, now).rows.map((r) => ({ ...r, confidence: 1 }));
}
