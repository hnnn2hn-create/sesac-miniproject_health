// 워커가 쓸 추출 모듈 고르기(2026-12-16 PM 결정). 시연 모드는 가짜 추출, 실제 모드는 Anthropic(키가 있을 때만).
// 실제 모드에 키가 없으면 LLM을 부르지 않고 작업을 실패로 끝내 수동 입력을 안내한다(가짜 값이 실제 기록에 섞이지 않게).
import "server-only";
import { createAnthropicExtractor } from "@/lib/extraction/anthropic";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { type Extractor, unconfiguredExtractor } from "@/lib/extraction/provider";
import { isDemoMode } from "@/lib/demo/mode";

export function workerExtractor(env: NodeJS.ProcessEnv = process.env): Extractor {
  if (isDemoMode(env)) return createFakeExtractor();
  const key = env.ANTHROPIC_API_KEY;
  return key ? createAnthropicExtractor(key) : unconfiguredExtractor;
}
