// 로컬 무료 추출기(Ollama, 2026-12-16 사용자 결정). 실제 Ollama 대신 가짜 전송으로 요청 모양·오류 코드·선택 순서를 본다.
import { describe, expect, it, vi } from "vitest";
import { fakeExtract } from "@/lib/extraction/fake";
import { createOllamaExtractor, ollamaConfigFromEnv, type PostJson } from "@/lib/extraction/ollama";
import { costUsd } from "@/lib/extraction/provider";
import { PROMPT_VERSION, SYSTEM_PROMPT } from "@/lib/extraction/prompt";
import { judgeGate } from "@/lib/eval/gate";
import { workerExtractor } from "@/lib/worker/extractor";

vi.mock("server-only", () => ({}));

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const config = { url: "http://127.0.0.1:11434", model: "qwen3.5:4b", timeoutMs: 1000 };
const pages = [
  { page_no: 1, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 1]) },
  { page_no: 2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 2]) },
];

function fakePost(reply: Response | Error | (() => Promise<Response>)) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const post: PostJson = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
    if (reply instanceof Error) throw reply;
    if (typeof reply === "function") return reply();
    return reply;
  };
  return { post, calls };
}

const chat = (content: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ message: { role: "assistant", content }, done: true, done_reason: "stop", prompt_eval_count: 2541, eval_count: 1200, ...extra }));

describe("Ollama 추출기(M-01 로컬, 고정 응답)", () => {
  it("같은 프롬프트·wire 스키마로 모든 페이지를 base64 이미지로 보내고 원문을 그대로 돌려준다", async () => {
    const text = JSON.stringify(fakeExtract("prescription"));
    const { post, calls } = fakePost(chat(text));
    const ex = createOllamaExtractor(config, post);
    expect(ex).toMatchObject({ provider: "ollama", modelId: "qwen3.5:4b", promptVersion: PROMPT_VERSION });

    const result = await ex.extract({ pages, declaredType: "prescription" });
    expect(result).toEqual({ rawText: text, usage: { input_tokens: 2541, output_tokens: 1200 } });

    const { url, body } = calls[0];
    expect(url).toBe("http://127.0.0.1:11434/api/chat");
    expect(body).toMatchObject({ model: "qwen3.5:4b", stream: false, think: false, options: { temperature: 0 } });
    expect(body.keep_alive).toBeTypeOf("string");
    expect((body.format as { oneOf?: unknown[] }).oneOf).toHaveLength(5);
    const messages = body.messages as { role: string; content: string; images?: string[] }[];
    expect(messages[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
    expect(messages[1].images).toEqual([Buffer.from(pages[0].jpeg).toString("base64"), Buffer.from(pages[1].jpeg).toString("base64")]);
    // 사용자가 고른 유형은 모델에 보내지 않는다(모델이 분류, F-01-R4)
    expect(JSON.stringify(messages[1])).not.toMatch(/prescription/);
  });

  it("모델 출력이 JSON이 아니어도 원문을 돌려준다(주민등록번호 검사를 파싱보다 먼저 하도록, F-01-R2c ②)", async () => {
    const { post } = fakePost(chat("주민번호 900101-1234567 {깨진"));
    const result = await createOllamaExtractor(config, post).extract({ pages, declaredType: null });
    expect(result.rawText).toBe("주민번호 900101-1234567 {깨진");
  });

  it("오류를 코드로 바꾼다", async () => {
    const run = (reply: Parameters<typeof fakePost>[0]) => createOllamaExtractor(config, fakePost(reply).post).extract({ pages, declaredType: null });
    const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    await expect(run(refused)).rejects.toMatchObject({ code: "llm_unavailable", final: false });
    await expect(run(new DOMException("timed out", "TimeoutError"))).rejects.toMatchObject({ code: "llm_timeout" });
    await expect(run(new DOMException("aborted", "AbortError"))).rejects.toMatchObject({ code: "llm_timeout" });
    await expect(run(new Response('{"error":"model not found"}', { status: 404 }))).rejects.toMatchObject({ code: "llm_not_configured", final: true });
    await expect(run(new Response("boom", { status: 500 }))).rejects.toMatchObject({ code: "llm_error", final: false });
    await expect(run(new Response("<html>not json"))).rejects.toMatchObject({ code: "llm_bad_response" });
    await expect(run(new Response('{"error":"bad"}'))).rejects.toMatchObject({ code: "llm_bad_response" });
    await expect(run(chat("{", { done_reason: "length" }))).rejects.toMatchObject({ code: "llm_truncated" });
  });

  it("실제 node:http 전송: 서버가 없으면 llm_unavailable", async () => {
    // 쓰이지 않는 포트(1)로 연결 거부를 만든다.
    const ex = createOllamaExtractor({ ...config, url: "http://127.0.0.1:1" });
    await expect(ex.extract({ pages, declaredType: null })).rejects.toMatchObject({ code: "llm_unavailable" });
  });

  it("원가는 0, 토큰 수는 응답의 prompt_eval_count·eval_count", () => {
    expect(costUsd("qwen3.5:4b", { input_tokens: 2541, output_tokens: 1200 }, "ollama")).toBe(0);
    expect(costUsd("qwen3.5:4b", { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });

  it("환경 변수: OLLAMA_MODEL이 없으면 null, 주소·시간 제한은 기본값", () => {
    expect(ollamaConfigFromEnv(env({}))).toBeNull();
    expect(ollamaConfigFromEnv(env({ OLLAMA_MODEL: "qwen3.5:4b" }))).toEqual({ url: "http://127.0.0.1:11434", model: "qwen3.5:4b", timeoutMs: 900_000 });
    expect(ollamaConfigFromEnv(env({ OLLAMA_MODEL: "m", OLLAMA_URL: "http://gpu-box:11434/", OLLAMA_TIMEOUT_MS: "1200000" }))).toEqual({
      url: "http://gpu-box:11434",
      model: "m",
      timeoutMs: 1_200_000,
    });
    expect(ollamaConfigFromEnv(env({ OLLAMA_MODEL: "m", OLLAMA_TIMEOUT_MS: "abc" }))?.timeoutMs).toBe(900_000);
  });
});

describe("워커 추출기 고르기(2026-12-16 결정)", () => {
  it("시연은 가짜, 실제 워커는 무료 로컬 Ollama만 사용한다", () => {
    expect(workerExtractor(env({ MVP_DEMO_MODE: "1", OLLAMA_MODEL: "qwen3.5:4b" })).provider).toBe("fake");
    expect(workerExtractor(env({ OLLAMA_MODEL: "qwen3.5:4b", ANTHROPIC_API_KEY: "k" }))).toMatchObject({ provider: "ollama", modelId: "qwen3.5:4b" });
    expect(workerExtractor(env({ ANTHROPIC_API_KEY: "k", ENABLE_PAID_EXTRACTION: "1" })).modelId).toBe("unconfigured");
    expect(workerExtractor(env({ OLLAMA_MODEL: "m", OLLAMA_URL: "https://external.example" })).modelId).toBe("unconfigured");
    expect(workerExtractor(env({ OLLAMA_MODEL: "m:cloud" })).modelId).toBe("unconfigured");
    expect(workerExtractor(env({})).modelId).toBe("unconfigured");
  });
});

describe("게이트: ollama는 실제 모델 측정", () => {
  it("ollama 리포트는 기준으로 판정한다(fake만 NOT_MEASURED)", () => {
    const acc = (rate: number, documents: number) => ({ documents, criticalExactMatch: rate, bootstrapLower95: rate });
    const run = (provider: string, rate: number) =>
      judgeGate({ accuracy: { provider, ranAt: "t", syntheticTest: acc(rate, 40), photo: acc(rate, 0) }, masking: null })[0].verdict;
    expect(run("ollama", 0.96)).toBe("PASS");
    expect(run("ollama", 0.5)).toBe("FAIL");
    expect(run("fake", 0.96)).toBe("NOT_MEASURED");
  });
});
