// [평가 전용] 정답을 시드로 조금씩 틀리게 바꿔 돌려주는 무료 가짜 추출기.
// 실제 모델 정확도가 아니라 평가 파이프라인(채점·집계·리포트)이 맞게 도는지 확인하는 용도다(사용자 결정: 비용 발생 단계 제외).
import type { Extraction } from "@/lib/extraction/schema";
import { isCriticalPath } from "@/lib/extraction/validate";
import type { Extractor, ExtractorResult } from "@/lib/extraction/provider";
import { createRng, seedOf, type Rng } from "./random";

export type NoiseRates = { critical: number; standard: number };
export const DEFAULT_NOISE: NoiseRates = { critical: 0.03, standard: 0.08 };

function perturb(value: unknown, rng: Rng): unknown {
  if (rng() < 0.2) return null;
  if (typeof value === "number") return value + (rng() < 0.5 ? 1 : 0.5);
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const day = Number(value.slice(8));
      return `${value.slice(0, 8)}${String(day === 28 ? 27 : day + 1).padStart(2, "0")}`;
    }
    return value.length > 1 ? value.slice(0, -1) : `${value}?`;
  }
  return value;
}

/** 정답 사본의 필드 값을 확률적으로 바꾼다(시드 고정 → 항상 같은 결과). */
export function noisyCopy(truth: Extraction, seed: number, rates: NoiseRates = DEFAULT_NOISE): Extraction {
  const rng = createRng(seed);
  const copy = structuredClone(truth) as Extraction;
  const walk = (node: unknown, path: string) => {
    if (node && typeof node === "object" && "value" in node && "confidence" in node) {
      const field = node as { value: unknown; confidence: number; absent_reason?: string };
      if (field.absent_reason === "not_extracted") return;
      const rate = isCriticalPath(path) ? rates.critical : rates.standard;
      if (rng() < rate) {
        const next = perturb(field.value, rng);
        field.value = next;
        field.confidence = 0.6;
        if (next === null) field.absent_reason = "unreadable";
        else delete field.absent_reason;
      } else {
        field.confidence = 0.95;
      }
      return;
    }
    if (Array.isArray(node)) node.forEach((c, i) => walk(c, `${path}[${i}]`));
    else if (node && typeof node === "object") for (const [k, c] of Object.entries(node)) walk(c, path ? `${path}.${k}` : k);
  };
  walk(copy.fields, "");
  walk({ issued_at: copy.issued_at, institution: copy.institution }, "");
  return copy;
}

/** 서류 하나용 가짜 추출기. extract()는 정답을 흔든 JSON을 모델 원출력처럼 돌려준다. */
export function createNoisyFakeExtractor(truth: Extraction, sampleId: string, runSeed: number, rates?: NoiseRates): Extractor {
  return {
    provider: "fake-noisy",
    modelId: "fake-noisy",
    promptVersion: "fake",
    async extract(): Promise<ExtractorResult> {
      return {
        rawText: JSON.stringify(noisyCopy(truth, runSeed ^ seedOf(sampleId), rates)),
        usage: { input_tokens: 0, output_tokens: 0 },
      };
    },
  };
}
