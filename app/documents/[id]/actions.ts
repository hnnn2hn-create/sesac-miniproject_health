"use server";
// [MVP 전용 — 0b B-0에서 삭제] SCR-05 확인 저장과 수동 입력 저장(F-01-R6·R7, 8.6·8.7, M-07).
// 화면이 보낸 계획은 믿지 않는다: 저장된 필드 행 + 사용자 입력(고친 값·확인 표시·선택)으로 서버가 계획을 다시 만들고,
// 저장소(DB에서는 confirm_document·save_manual_extraction)가 권한·상태·소속을 다시 검사한다.
import { revalidatePath } from "next/cache";
import { ko } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";
import { manualRows, parseFieldInput } from "@/lib/extraction/fields";
import { EXTRACTABLE_TYPES, EXTRACTION_SCHEMA_VERSION, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { existingMedications, planFromSubmission, type ReviewSubmission, visitsOf } from "@/lib/records/review";
import type { SaveResult } from "@/components/demo/screens/review";

const isExtractable = (t: string | null): t is ExtractableDocumentType => EXTRACTABLE_TYPES.includes(t as ExtractableDocumentType);

function failure(e: unknown): SaveResult {
  if (e instanceof DataAccessError) return { ok: false, code: e.code };
  throw e;
}

export async function confirmReviewAction(submission: ReviewSubmission): Promise<SaveResult> {
  const ctx = await loadDemo();
  if (!ctx) return { ok: false, code: "not_found" };
  try {
    const review = await ctx.repo.getReview(String(submission.document_id));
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
    await ctx.repo.confirmDocument({
      document_id: review.document.id,
      extraction_id: review.extraction.id,
      values: result.values,
      plan: result.plan,
    });
  } catch (e) {
    return failure(e);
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
  const ctx = await loadDemo();
  if (!ctx) return { ok: false, code: "not_found" };
  try {
    const review = await ctx.repo.getReview(String(input.document_id));
    const type = review.document.document_type;
    if (!isExtractable(type)) return { ok: false, code: "invalid" };
    const values: Record<string, unknown> = {};
    for (const [path, raw] of Object.entries(input.values ?? {})) {
      const parsed = parseFieldInput(path, String(raw));
      if (!parsed.ok) return { ok: false, code: "invalid_input" };
      values[path] = parsed.value;
    }
    const items = Math.min(Math.max(Math.trunc(Number(input.items) || 1), 1), 30);
    const rows = manualRows(type, values, items, Math.trunc(Number(input.source_page) || 1));
    if (!rows) return { ok: false, code: "invalid_input" };
    await ctx.repo.saveManualExtraction(review.document.id, rows, EXTRACTION_SCHEMA_VERSION);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
