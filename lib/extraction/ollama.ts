// M-01 로컬 무료 구현(Ollama, 2026-12-16 사용자 결정: 평가셋 측정과 실제 모드 읽기를 무료 로컬 AI로).
// Anthropic 구현과 같은 프롬프트·wire 스키마를 쓰고, 원문(rawText)을 그대로 돌려준다:
// 워커가 원출력에서 주민등록번호 형식을 먼저 찾은 뒤 strict 스키마로 파싱한다(F-01-R2c ②, lib/worker/extract.ts ④⑤).
// 서버에서만 쓴다(OLLAMA_URL·OLLAMA_MODEL은 서버 전용, NEXT_PUBLIC_ 금지·ACC-4). 오류에는 코드만 남긴다(NFR-07).
// 서류가 이 기기(또는 자체 서버) 밖으로 나가지 않으므로 비용은 0이다. CPU 추론은 느려서 시간 제한을 넉넉히 둔다.
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { z } from "zod";
import { PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt";
import { type Extractor, ExtractorError, type ExtractorInput, type ExtractorResult } from "./provider";
import { extractionWireSchema } from "./schema";

/** 평가 실행기 기본 모델(OLLAMA_MODEL이 없을 때). 워커는 OLLAMA_MODEL이 있을 때만 Ollama를 쓴다. */
export const OLLAMA_DEFAULT_MODEL = "qwen3.5:4b";
export const OLLAMA_DEFAULT_URL = "http://127.0.0.1:11434";
/** CPU 추론은 서류 1장에 몇 분이 걸릴 수 있다. OLLAMA_TIMEOUT_MS로 바꾼다. */
export const OLLAMA_DEFAULT_TIMEOUT_MS = 900_000;
/** 이미지 토큰 + 시스템 프롬프트 + 출력 JSON이 들어가는 크기. */
const NUM_CTX = 16_384;
/** 출력이 반복으로 끝없이 길어지는 것을 막는다. 넘으면 done_reason "length" → llm_truncated. */
const NUM_PREDICT = 8_192;
/** 서류 사이에 모델을 다시 올리지 않도록. */
const KEEP_ALIVE = "30m";

const outputFormat = z.toJSONSchema(extractionWireSchema);

export type OllamaConfig = { url: string; model: string; timeoutMs: number };

export function ollamaConfigFromEnv(env: NodeJS.ProcessEnv, fallbackModel?: string): OllamaConfig | null {
  const model = env.OLLAMA_MODEL?.trim() || fallbackModel;
  if (!model) return null;
  const timeout = Number(env.OLLAMA_TIMEOUT_MS);
  return {
    url: (env.OLLAMA_URL?.trim() || OLLAMA_DEFAULT_URL).replace(/\/+$/, ""),
    model,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : OLLAMA_DEFAULT_TIMEOUT_MS,
  };
}

/** JSON 본문 POST. 테스트는 가짜를 넘긴다. */
export type PostJson = (url: string, init: { body: string; signal: AbortSignal }) => Promise<Response>;

/**
 * 기본 전송은 전역 fetch 대신 node:http다. Node fetch(undici)는 응답 머리글을 300초까지만 기다리는데,
 * Ollama는 첫 토큰이 나올 때까지 머리글을 보내지 않아 CPU에서 이미지 읽기가 5분을 넘으면 연결 오류로 끝난다(2026-12-16 실측).
 * 시간 제한은 signal(OLLAMA_TIMEOUT_MS) 하나로만 건다.
 */
export const nodePostJson: PostJson = (url, { body, signal }) =>
  new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.request(url, { method: "POST", headers: { "content-type": "application/json" }, signal }, (res) => {
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status: res.statusCode ?? 500 }));
    });
    req.on("error", reject);
    req.end(body);
  });

type ChatResponse = {
  message?: { content?: unknown };
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
};

const isAbort = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

export function createOllamaExtractor(config: OllamaConfig, post: PostJson = nodePostJson): Extractor {
  return {
    provider: "ollama",
    modelId: config.model,
    promptVersion: PROMPT_VERSION,
    async extract({ pages }: ExtractorInput): Promise<ExtractorResult> {
      const order = pages.map((p) => `${p.page_no}쪽`).join(", ");
      const body = {
        model: config.model,
        stream: false,
        // 생각 단계를 끈다(CPU에서 출력 토큰이 곧 시간). 결과는 같은 스키마 검사를 거친다.
        think: false,
        keep_alive: KEEP_ALIVE,
        format: outputFormat,
        options: { temperature: 0, num_ctx: NUM_CTX, num_predict: NUM_PREDICT },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: `사진은 순서대로 ${order}입니다. 이 서류 1건을 출력 형식에 맞게 옮겨 적어 주세요.`,
            images: pages.map((p) => Buffer.from(p.jpeg).toString("base64")),
          },
        ],
      };

      const signal = AbortSignal.timeout(config.timeoutMs);
      let res: Response;
      try {
        res = await post(`${config.url}/api/chat`, { body: JSON.stringify(body), signal });
      } catch (e) {
        if (isAbort(e)) throw new ExtractorError("llm_timeout");
        // 연결 거부·주소 없음: Ollama가 꺼져 있다.
        throw new ExtractorError("llm_unavailable");
      }

      // 모델이 설치되지 않음(404)은 다시 해도 같다.
      if (res.status === 404) throw new ExtractorError("llm_not_configured", true);
      if (!res.ok) throw new ExtractorError("llm_error");

      let text: string;
      try {
        text = await res.text();
      } catch (e) {
        if (isAbort(e) || signal.aborted) throw new ExtractorError("llm_timeout");
        throw new ExtractorError("llm_unavailable");
      }
      let data: ChatResponse;
      try {
        data = JSON.parse(text) as ChatResponse;
      } catch {
        throw new ExtractorError("llm_bad_response");
      }
      if (data.error || typeof data.message?.content !== "string") throw new ExtractorError("llm_bad_response");
      if (data.done_reason === "length") throw new ExtractorError("llm_truncated");

      return {
        rawText: data.message.content,
        usage: { input_tokens: data.prompt_eval_count ?? 0, output_tokens: data.eval_count ?? 0 },
      };
    },
  };
}
