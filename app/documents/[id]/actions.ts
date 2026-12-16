"use server";
// SCR-05 확인 저장과 수동 입력 저장(F-01-R6·R7).
// 화면이 보낸 계획은 믿지 않는다: 저장된 필드 행 + 사용자 입력(고친 값·확인 표시·선택)으로 서버가 계획을 다시 만들고,
// 저장소(DB에서는 confirm_document·save_manual_extraction)가 권한·상태·소속을 다시 검사한다.
import { revalidatePath } from "next/cache";
import { ko } from "@/lib/copy/ko";
import { readDocumentContext } from "@/lib/data/document-review";
import { valueContainsRrn } from "@/lib/extraction/rrn";
import { manualRows, parseFieldInput } from "@/lib/extraction/fields";
import { EXTRACTABLE_TYPES, EXTRACTION_SCHEMA_VERSION, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { existingMedications, planFromSubmission, type ReviewSubmission, visitsOf } from "@/lib/records/review";
import type { SaveResult } from "@/components/demo/screens/review";

const isExtractable = (t: string | null): t is ExtractableDocumentType => EXTRACTABLE_TYPES.includes(t as ExtractableDocumentType);

export async function confirmReviewAction(submission: ReviewSubmission): Promise<SaveResult> {
  try {
    const ctx = await readDocumentContext(String(submission.document_id));
    if (!ctx?.review.can_edit) return { ok: false, code: "not_found" };
    const { review, supabase } = ctx;
    const type = review.document.document_type;
    if (!review.extraction || review.extraction.id !== submission.extraction_id || !isExtractable(type)) {
      return { ok: false, code: "invalid" };
    }
    const result = planFromSubmission(
      {
        documentType: type,
        rows: review.fields,
        medications: existingMedications(review.medications, review.prescription_backed),
        visits: visitsOf(review.records),
        now: new Date(),
        titles: ko.demo.records.titles,
      },
      {
        edits: submission.edits ?? {},
        checked: Array.isArray(submission.checked) ? submission.checked : [],
        line_choices: submission.line_choices ?? {},
        department_code: submission.department_code,
        merge_decisions: submission.merge_decisions ?? {},
      },
    );
    if (!result.ok) return { ok: false, code: result.code };
    if (valueContainsRrn(result.values)) return { ok: false, code: "invalid_input" };
    const { error } = await supabase.rpc("confirm_document", {
      p_document_id: review.document.id,
      p_extraction_id: review.extraction.id,
      p_values: result.values,
      p_records: result.plan.records,
      p_medications: result.plan.medications,
    });
    if (error) return { ok: false, code: "invalid" };
  } catch {
    return { ok: false, code: "invalid" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export type ManualInput = {
  document_id: string;
  /** field_path → 입력 문자열. */
  values: Record<string, string>;
  items: number;
  source_page: number;
};

/** 수동 입력(F-01-R7): 서버가 M-04(V-01~V-05, 위험 등급, needs_attention)를 다시 계산해 저장한다. 저장 뒤 확인 화면으로. */
export async function saveManualAction(input: ManualInput): Promise<SaveResult> {
  try {
    const ctx = await readDocumentContext(String(input.document_id));
    if (!ctx?.review.can_edit) return { ok: false, code: "not_found" };
    const { review, supabase } = ctx;
    const type = review.document.document_type;
    if (!isExtractable(type)) return { ok: false, code: "invalid" };
    const values: Record<string, unknown> = {};
    for (const [path, raw] of Object.entries(input.values ?? {})) {
      const parsed = parseFieldInput(path, String(raw));
      if (!parsed.ok || valueContainsRrn(parsed.value)) return { ok: false, code: "invalid_input" };
      values[path] = parsed.value;
    }
    const items = Math.min(Math.max(Math.trunc(Number(input.items) || 1), 1), 30);
    const rows = manualRows(type, values, items, Math.trunc(Number(input.source_page) || 1));
    if (!rows) return { ok: false, code: "invalid_input" };
    const { error } = await supabase.rpc("save_manual_extraction", {
      p_document_id: review.document.id, p_schema_version: EXTRACTION_SCHEMA_VERSION, p_fields: rows,
    });
    if (error) return { ok: false, code: "invalid" };
  } catch {
    return { ok: false, code: "invalid" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
