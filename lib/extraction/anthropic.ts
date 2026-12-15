// M-01 Anthropic 구현(Q-07 1차 후보, 2026-12-16 PM 결정: Claude Sonnet 5.5로 먼저 연결, S2-4 평가셋에서 확정).
// 구조화 출력(output_config.format + zodOutputFormat)으로 부록 A 형식을 강제하되, 자동 파싱(messages.parse)은 쓰지 않는다:
// 파싱이 실패해도 원출력에서 주민등록번호 형식을 먼저 찾아야 하므로(F-01-R2c ②) 원문을 받아 워커가 직접 검사·파싱한다.
// 서버에서만 쓴다(키는 lib/worker/extractor.ts가 ANTHROPIC_API_KEY에서 읽어 넘긴다, NEXT_PUBLIC_ 금지·ACC-4). 오류에는 코드만 남긴다(NFR-07).
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { type Extractor, ExtractorError, type ExtractorInput, type ExtractorResult } from "./provider";
import { extractionWireSchema } from "./schema";

/** 2026-12-16 PM 결정(중급 Sonnet). 바꾸면 평가셋을 다시 돌린다(NFR-17, M-01 "변경"). */
export const ANTHROPIC_MODEL_ID = "claude-sonnet-5-5";
/** 서류 10쪽까지 한 번에 보내므로 넉넉히. 비스트리밍 요청이 SDK 시간 제한 안에 끝나도록 16000. */
const MAX_TOKENS = 16_000;
/** 워커 실행 예산(45초) 안에서 끝나도록. 시간 초과는 작업 재시도 1회(E3)로 처리한다. */
const TIMEOUT_MS = 45_000;

const outputFormat = zodOutputFormat(extractionWireSchema);

export function createAnthropicExtractor(apiKey: string, client: Anthropic = new Anthropic({ apiKey, maxRetries: 0, timeout: TIMEOUT_MS })): Extractor {
  return {
    provider: "anthropic",
    modelId: ANTHROPIC_MODEL_ID,
    promptVersion: PROMPT_VERSION,
    async extract({ pages }: ExtractorInput): Promise<ExtractorResult> {
      const content: Anthropic.ContentBlockParam[] = [];
      for (const page of pages) {
        content.push({ type: "text", text: `${page.page_no}쪽` });
        content.push({
          type: "image",
          source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(page.jpeg).toString("base64") },
        });
      }
      content.push({ type: "text", text: "이 서류 1건을 출력 형식에 맞게 옮겨 적어 주세요." });

      let response: Anthropic.Message;
      try {
        response = await client.messages.create({
          model: ANTHROPIC_MODEL_ID,
          max_tokens: MAX_TOKENS,
          system: SYSTEM_PROMPT,
          messages: [{ role: "user", content }],
          output_config: { format: { type: "json_schema", schema: outputFormat.schema } },
        });
      } catch (e) {
        if (e instanceof Anthropic.APIConnectionTimeoutError) throw new ExtractorError("llm_timeout");
        if (e instanceof Anthropic.RateLimitError) throw new ExtractorError("llm_rate_limited");
        if (e instanceof Anthropic.AuthenticationError) throw new ExtractorError("llm_not_configured", true);
        throw new ExtractorError("llm_error");
      }

      if (response.stop_reason === "refusal") throw new ExtractorError("llm_refused");
      if (response.stop_reason === "max_tokens") throw new ExtractorError("llm_truncated");
      const rawText = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      return {
        rawText,
        usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
      };
    },
  };
}
