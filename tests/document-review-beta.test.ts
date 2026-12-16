import { beforeEach, expect, it, vi } from "vitest";
import { confirmReviewAction } from "@/app/documents/[id]/actions";
import { fakeExtract } from "@/lib/extraction/fake";
import { buildFieldRows } from "@/lib/extraction/validate";

const state = vi.hoisted(() => ({ editable: true, rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/data/document-review", () => ({
  readDocumentContext: async () => ({
    supabase: { rpc: state.rpc },
    review: {
      document: { id: "doc", document_type: "prescription" }, extraction: { id: "ext" },
      can_edit: state.editable, fields, medications: [], prescription_backed: {}, records: [],
    },
  }),
}));
const fields = buildFieldRows(fakeExtract("prescription")).rows;
const submission = {
  document_id: "doc", extraction_id: "ext", edits: {},
  checked: fields.filter(field => field.needs_attention).map(field => field.field_path),
  line_choices: {}, merge_decisions: {},
};
beforeEach(() => {
  state.editable = true;
  state.rpc.mockReset().mockResolvedValue({ error: null });
});

it("B-0 저장된 추출 필드에서 확정 계획을 다시 만들고 실제 저장 RPC로 보낸다", async () => {
  expect(await confirmReviewAction(submission)).toEqual({ ok: true });
  expect(state.rpc).toHaveBeenCalledWith("confirm_document", expect.objectContaining({
    p_document_id: "doc", p_extraction_id: "ext",
    p_records: expect.arrayContaining([expect.objectContaining({ record_type: "prescription" })]),
    p_medications: expect.arrayContaining([expect.objectContaining({ op: "insert" })]),
  }));
});

it("B-0 조회 전용 사용자 또는 다른 추출 결과는 저장 호출을 할 수 없다", async () => {
  expect(await confirmReviewAction({ ...submission, extraction_id: "foreign" })).toEqual({ ok: false, code: "invalid" });
  state.editable = false;
  expect(await confirmReviewAction(submission)).toEqual({ ok: false, code: "not_found" });
  expect(state.rpc).not.toHaveBeenCalled();
});
