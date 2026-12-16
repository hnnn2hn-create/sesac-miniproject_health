// 서류 단위 추출 작업(PRD F-01-R12·R13, F-01-R2c ②, 5.3.4 M-01, E2·E3, NFR-18).
// 순서를 바꾸지 않는다: ① 행 준비(begin, TR-4·TR-5) ② precheck_extraction ③ 외부 LLM 호출 ④ 주민등록번호 형식 검사
// ⑤ 스키마 검사 ⑥ 규칙 검증과 저장. ①②에서 막히면 LLM은 호출되지 않는다(AC-F01-2·10·16).
// 기록에는 결과 코드만 남긴다. 모델 원출력·필드 값은 로그로 내보내지 않는다(NFR-07).
import { costUsd, type Extractor, ExtractorError, type ExtractorUsage } from "@/lib/extraction/provider";
import { containsRrn, valueContainsRrn } from "@/lib/extraction/rrn";
import { EXTRACTABLE_TYPES, type ExtractableDocumentType, EXTRACTION_SCHEMA_VERSION, extractionSchema, type Extraction } from "@/lib/extraction/schema";
import { buildFieldRows, type FieldRow, type ValidationReport } from "@/lib/extraction/validate";

export type ExtractionMeta = { provider: string; model_id: string; prompt_version: string; schema_version: string };

export type BeginResult =
  | { outcome: "skip"; extraction_id: null; document_type: string | null }
  | { outcome: "manual"; extraction_id: null; document_type: string | null }
  | { outcome: "ok"; extraction_id: string; document_type: string | null };

export type FinishInput = {
  extractionId: string;
  jobId: string;
  documentType: ExtractableDocumentType;
  issuedAt: string | null;
  institution: string | null;
  raw: Extraction;
  report: ValidationReport;
  rows: FieldRow[];
  latencyMs: number;
  usage: ExtractorUsage;
  costUsd: number | null;
};

export type IdentifierInput = Pick<FinishInput, "extractionId" | "jobId" | "latencyMs" | "usage" | "costUsd">;

/** 추출 작업에 필요한 저장소 기능. 실제는 supabase-backend.ts(DB 함수), 시연은 demo-backend.ts. */
export interface ExtractionBackend {
  beginExtraction(jobId: string, meta: ExtractionMeta): Promise<BeginResult>;
  precheckExtraction(extractionId: string): Promise<{ ok: boolean; reason: string | null }>;
  extractionPages(extractionId: string): Promise<{ page_no: number; storage_path: string }[]>;
  readObject(path: string): Promise<Uint8Array | null>;
  blockExtraction(extractionId: string, jobId: string, reason: string): Promise<void>;
  /** 저장. 중복으로 보이는 확정 서류 id(V-06)를 돌려준다. */
  finishExtraction(input: FinishInput): Promise<string | null>;
  rejectExtractionIdentifier(input: IdentifierInput): Promise<void>;
}

export type ExtractOutcome = "extracted" | "manual" | "blocked" | "identifier_detected" | "skipped";

/** 재시도할 실패(작업 실패 처리로 넘김). final이면 재시도 없이 바로 끝낸다. */
export class ExtractJobError extends Error {
  constructor(
    readonly code: string,
    readonly final: boolean = false,
  ) {
    super(code);
  }
}

const asDeclared = (t: string | null): ExtractableDocumentType | null =>
  (EXTRACTABLE_TYPES as readonly string[]).includes(t ?? "") ? (t as ExtractableDocumentType) : null;

export async function runExtract(
  backend: ExtractionBackend,
  extractor: Extractor,
  jobId: string,
  options: { now?: () => number; clock?: () => Date } = {},
): Promise<ExtractOutcome> {
  const now = options.now ?? (() => performance.now());
  const meta: ExtractionMeta = {
    provider: extractor.provider,
    model_id: extractor.modelId,
    prompt_version: extractor.promptVersion,
    schema_version: EXTRACTION_SCHEMA_VERSION,
  };

  // ① 행 준비. 외부 처리 미동의면 manual(LLM 호출 없음, E2).
  const begun = await backend.beginExtraction(jobId, meta);
  if (begun.outcome === "skip") return "skipped";
  if (begun.outcome === "manual") return "manual";
  const extractionId = begun.extraction_id;

  // ② LLM 호출 직전 재검사(재시도도 반드시 거친다).
  const pre = await backend.precheckExtraction(extractionId);
  if (!pre.ok) {
    await backend.blockExtraction(extractionId, jobId, pre.reason ?? "unknown");
    return "blocked";
  }

  const pageRows = await backend.extractionPages(extractionId);
  if (pageRows.length === 0) throw new ExtractJobError("no_pages", true);
  const pages = [];
  for (const p of pageRows) {
    const jpeg = await backend.readObject(p.storage_path);
    if (!jpeg) throw new ExtractJobError("page_missing");
    pages.push({ page_no: p.page_no, jpeg });
  }

  // ③ 외부 LLM 호출
  const t0 = now();
  let result;
  try {
    result = await extractor.extract({ pages, declaredType: asDeclared(begun.document_type) });
  } catch (e) {
    if (e instanceof ExtractorError) throw new ExtractJobError(e.code, e.final);
    throw new ExtractJobError("llm_error");
  }
  const latencyMs = Math.round(now() - t0);
  const cost = costUsd(extractor.modelId, result.usage, extractor.provider);

  // ④ 주민등록번호 형식: 원출력 전체에서 먼저 본다(파싱이 실패해도 검사). 보이면 저장하지 않는다.
  let parsedJson: unknown = undefined;
  try {
    parsedJson = JSON.parse(result.rawText);
  } catch {
    parsedJson = undefined;
  }
  if (containsRrn(result.rawText) || (parsedJson !== undefined && valueContainsRrn(parsedJson))) {
    await backend.rejectExtractionIdentifier({ extractionId, jobId, latencyMs, usage: result.usage, costUsd: cost });
    return "identifier_detected";
  }

  // ⑤ 저장 기준 스키마(부록 A 1.3.0) 검사. 위반은 같은 행으로 1회 재시도(M-01 "실패").
  if (parsedJson === undefined) throw new ExtractJobError("schema_invalid");
  const parsed = extractionSchema.safeParse(parsedJson);
  if (!parsed.success) throw new ExtractJobError("schema_invalid");
  const extraction = parsed.data;

  // ⑥ 규칙 검증(V-01~V-05) → 저장(V-06은 DB)
  const { rows, report } = buildFieldRows(extraction, options.clock?.() ?? new Date());
  // 보낸 페이지 밖을 가리키는 출처는 확인 화면에서 원본으로 갈 수 없다(AC-F01-3).
  const sentPages = new Set(pages.map((p) => p.page_no));
  if (rows.some((r) => !sentPages.has(r.source_page))) throw new ExtractJobError("schema_invalid");
  await backend.finishExtraction({
    extractionId,
    jobId,
    documentType: extraction.document_type,
    issuedAt: extraction.issued_at.value,
    institution: extraction.institution.value,
    raw: extraction,
    report,
    rows,
    latencyMs,
    usage: result.usage,
    costUsd: cost,
  });
  return "extracted";
}
