// 평가 실행 한 건(워커와 같은 순서): 가리기 → 가림 확인(checkPage) → 추출 → 주민등록번호 형식 검사 → 저장 형식(strict) 검사 → 정답 비교.
// 가림 확인이나 번호 검사에서 멈춘 서류는 모든 필드를 틀린 것으로 센다(실제 앱에서도 필드가 저장되지 않으므로).
import { containsRrn } from "@/lib/extraction/rrn";
import { extractionSchema, type Extraction } from "@/lib/extraction/schema";
import { type Extractor, ExtractorError } from "@/lib/extraction/provider";
import { KR_PRESCRIPTION_V1 } from "@/lib/upload/templates";
import { checkPage } from "@/lib/worker/mask-check";
import { isCovered, paintRegions, type Box } from "./render";
import { compareExtraction, type DocResult } from "./score";

export type EvalInput = {
  id: string;
  source: "synthetic" | "photo";
  split: string;
  tags: string[];
  /** 가리기 전 이미지(정규화된 JPEG). */
  image: Uint8Array;
  width: number;
  height: number;
  /** 정답 주민등록번호 영역(D-12·D-12b). */
  rrnBoxes: Box[];
  /** 가릴 영역(합성은 템플릿 미리 선택, 실촬영은 manifest의 영역). */
  maskRegions: (Box & { kind: "rrn" | "name" | "manual" })[];
  templateId: string | null;
  truth: Extraction;
};

export async function evaluateOne(input: EvalInput, extractor: Extractor): Promise<DocResult> {
  const base = { id: input.id, source: input.source, split: input.split, tags: input.tags };
  const maskMissGeom = input.rrnBoxes.some((b) => !isCovered(b, input.maskRegions));
  const fail = (status: DocResult["status"], extra: Partial<DocResult> = {}): DocResult => ({
    ...base,
    maskMiss: maskMissGeom,
    identifierInOutput: false,
    status,
    fields: compareExtraction(input.truth, null),
    ...extra,
  });

  const masked = await paintRegions(input.image, input.maskRegions);
  const check = await checkPage(
    masked,
    {
      page_no: 1,
      mask_regions: input.maskRegions.map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h })),
      template_id: input.templateId,
      no_identifier_confirmed: false,
      width_px: input.width,
      height_px: input.height,
    },
    1,
  );
  if (!check.ok) return fail("mask_rejected");

  let rawText: string;
  const t0 = performance.now();
  let latencyMs: number;
  try {
    const result = await extractor.extract({ pages: [{ page_no: 1, jpeg: masked }], declaredType: null });
    rawText = result.rawText;
    latencyMs = Math.round(performance.now() - t0);
  } catch (e) {
    const errorCode = e instanceof ExtractorError ? e.code : "llm_error";
    return fail("extract_failed", { latencyMs: Math.round(performance.now() - t0), errorCode });
  }
  if (containsRrn(rawText)) return fail("identifier_detected", { identifierInOutput: true, latencyMs });

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return fail("schema_invalid", { latencyMs });
  }
  const strict = extractionSchema.safeParse(parsed);
  if (!strict.success) return fail("schema_invalid", { latencyMs });

  return { ...base, maskMiss: maskMissGeom, identifierInOutput: false, status: "ok", fields: compareExtraction(input.truth, strict.data), latencyMs };
}

export const SYNTHETIC_TEMPLATE_ID = KR_PRESCRIPTION_V1.id;
