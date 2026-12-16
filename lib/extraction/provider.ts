// M-01 추출 모듈의 공통 약속(PRD 5.3.4). 벤더 SDK는 이 인터페이스 뒤에 하나만 둔다(Q-07: 벤더는 S2-4 평가셋 측정으로 확정).
// 입력은 서류 1건의 가림 확인을 통과한 페이지뿐이다. 원본·다른 서류·프로필 정보는 넣지 않는다.
// 오류는 코드만 담는다(모델 응답·요청 본문을 오류 메시지에 넣지 않음, NFR-07).
import type { ExtractableDocumentType } from "./schema";

export type ExtractorPage = { page_no: number; jpeg: Uint8Array };

export type ExtractorUsage = { input_tokens: number; output_tokens: number };

export type ExtractorResult = {
  /** 모델이 돌려준 원출력 텍스트(JSON). 저장 전에 주민등록번호 형식 검사와 스키마 검사를 거친다. */
  rawText: string;
  usage: ExtractorUsage;
};

export type ExtractorInput = {
  pages: ExtractorPage[];
  /** 업로드 때 사용자가 고른 유형. 실제 모델에는 보내지 않는다(모델이 분류, F-01-R4). 가짜 추출만 쓴다. */
  declaredType: ExtractableDocumentType | null;
};

export interface Extractor {
  readonly provider: string;
  readonly modelId: string;
  readonly promptVersion: string;
  extract(input: ExtractorInput): Promise<ExtractorResult>;
}

/** 추출 실패 코드. final이면 재시도하지 않는다(예: 키 없음). */
export type ExtractorErrorCode =
  | "llm_not_configured"
  | "llm_timeout"
  | "llm_refused"
  | "llm_truncated"
  | "llm_rate_limited"
  /** 로컬 모델 서버(Ollama)에 연결할 수 없음(꺼짐·연결 거부). */
  | "llm_unavailable"
  /** 응답 본문이 JSON이 아니거나 형식이 다름(모델 출력 자체의 JSON 오류는 워커가 schema_invalid로 처리). */
  | "llm_bad_response"
  | "llm_error";

export class ExtractorError extends Error {
  constructor(
    readonly code: ExtractorErrorCode,
    readonly final: boolean = false,
  ) {
    super(code);
    this.name = "ExtractorError";
  }
}

/**
 * 모델별 토큰 단가(USD / 100만 토큰, Anthropic 1st-party 표준 단가, 2026-11-03 기준 claude-api 스킬 표).
 * 서류 1건 원가 = 입력 토큰 × 입력 단가 + 출력 토큰 × 출력 단가(NFR-18). 단가가 바뀌면 이 표만 고친다.
 */
export const PRICE_PER_MTOK_USD: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  fake: { input: 0, output: 0 },
};

/** 이 기기(자체 서버)에서 도는 무료 추출기. 모델 이름과 상관없이 원가 0. */
export const LOCAL_PROVIDERS: readonly string[] = ["ollama"];

/** 단가표에 없는 모델이면 null(원가 미상). 로컬 추출기는 0. */
export function costUsd(modelId: string, usage: ExtractorUsage, provider?: string): number | null {
  if (provider && LOCAL_PROVIDERS.includes(provider)) return 0;
  const price = PRICE_PER_MTOK_USD[modelId];
  if (!price) return null;
  const usd = (usage.input_tokens * price.input + usage.output_tokens * price.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/** 키가 없는 실제 모드: LLM을 부르지 않고 작업을 바로 실패로 끝낸다(수동 입력 안내). */
export const unconfiguredExtractor: Extractor = {
  provider: "anthropic",
  modelId: "unconfigured",
  promptVersion: "none",
  async extract() {
    throw new ExtractorError("llm_not_configured", true);
  },
};
