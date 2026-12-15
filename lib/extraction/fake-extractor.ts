// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 추출기. 가짜 추출 결과(lib/extraction/fake.ts)를 모델 원출력처럼 돌려준다.
// 테스트는 rawText를 바꿔 끼워 주민등록번호 검출·스키마 위반을 흉내 낸다.
import { fakeExtract } from "./fake";
import type { Extractor, ExtractorInput, ExtractorResult } from "./provider";

export function createFakeExtractor(
  override?: (input: ExtractorInput) => Partial<ExtractorResult> | Promise<Partial<ExtractorResult>>,
): Extractor & { calls: number } {
  const extractor = {
    provider: "fake",
    modelId: "fake",
    promptVersion: "fake",
    calls: 0,
    async extract(input: ExtractorInput): Promise<ExtractorResult> {
      extractor.calls += 1;
      const base: ExtractorResult = {
        rawText: JSON.stringify(fakeExtract(input.declaredType ?? "prescription")),
        usage: { input_tokens: 0, output_tokens: 0 },
      };
      return { ...base, ...(override ? await override(input) : {}) };
    },
  };
  return extractor;
}
