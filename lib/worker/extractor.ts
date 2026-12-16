// 워커가 쓸 추출 모듈 고르기. 시연 모드는 가짜 추출.
// 실제 모드는 무료 로컬 Ollama를 사용한다.
// Ollama 설정이 없거나 유효하지 않으면 직접 입력으로 이어진다.
import "server-only";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { createOllamaExtractor, ollamaConfigFromEnv, OLLAMA_DEFAULT_TIMEOUT_MS } from "@/lib/extraction/ollama";
import { type Extractor, unconfiguredExtractor } from "@/lib/extraction/provider";
import { isDemoMode } from "@/lib/demo/mode";

export function workerExtractor(env: NodeJS.ProcessEnv = process.env): Extractor {
  if (isDemoMode(env)) return createFakeExtractor();
  const ollama = ollamaConfigFromEnv(env);
  if (ollama) {
    const url = URL.parse(ollama.url);
    const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
    if (!local || /(?:-cloud|:cloud)(?:$|:)/i.test(ollama.model)) return unconfiguredExtractor;
    return createOllamaExtractor({ ...ollama, timeoutMs: Math.min(ollama.timeoutMs, OLLAMA_DEFAULT_TIMEOUT_MS) });
  }
  return unconfiguredExtractor;
}
