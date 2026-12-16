// 정확도 게이트 판정(S3-3, AC-F01-5·NFR-02, PRD 12장 3단계 끝). 최신 평가 리포트와 마스킹 리포트를 받아 기준마다 판정한다.
// 가짜 추출기로 잰 정확도는 모델 정확도가 아니므로 PASS가 될 수 없고 NOT_MEASURED다.
// 부트스트랩 하한은 보고만 하고 판정에 쓰지 않는다(AC-F01-5).
import type { MaskingGroup } from "./masking";

export type Verdict = "PASS" | "FAIL" | "NOT_MEASURED";

export type GateCriterion = { id: string; label: string; verdict: Verdict; detail: string };

/** 실제 모델 추출기만 정확도 판정에 쓴다(로컬 Ollama 포함). 그 밖(fake 등)은 파이프라인 점검이다. */
export const MODEL_PROVIDERS: readonly string[] = ["anthropic", "ollama"];

export const GATE_RULES = {
  syntheticMinRate: 0.95,
  syntheticMinDocs: 40,
  photoMinRate: 0.9,
  photoMinDocs: 20,
  syntheticMaskRegions: 300,
  photoMaskRegions: 100,
} as const;

type AccuracyGroup = { documents: number; criticalExactMatch: number | null; bootstrapLower95: number | null };

export type GateInputs = {
  accuracy: { provider: string; ranAt: string; syntheticTest: AccuracyGroup; photo: AccuracyGroup } | null;
  masking: { ranAt: string; synthetic: MaskingGroup; photo: MaskingGroup } | null;
};

const pct = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(1)}%`);

function accuracyCriterion(
  id: string,
  label: string,
  acc: GateInputs["accuracy"],
  pickGroup: (a: NonNullable<GateInputs["accuracy"]>) => AccuracyGroup,
  minRate: number,
  minDocs: number,
): GateCriterion {
  if (!acc) return { id, label, verdict: "NOT_MEASURED", detail: "평가 리포트 없음(npm run eval)" };
  const g = pickGroup(acc);
  const measured = `${g.documents}장, 점추정 ${pct(g.criticalExactMatch)}, 하한 ${pct(g.bootstrapLower95)}(보고만)`;
  if (!MODEL_PROVIDERS.includes(acc.provider)) {
    return { id, label, verdict: "NOT_MEASURED", detail: `추출기 '${acc.provider}'는 모델이 아님(파이프라인 점검): ${measured}` };
  }
  if (g.documents < minDocs || g.criticalExactMatch === null) {
    return { id, label, verdict: "NOT_MEASURED", detail: `서류 ${g.documents}장 < ${minDocs}장` };
  }
  return { id, label, verdict: g.criticalExactMatch >= minRate ? "PASS" : "FAIL", detail: `${acc.provider}: ${measured}` };
}

function maskingCriterion(id: string, label: string, g: MaskingGroup | null, minRegions: number): GateCriterion {
  if (!g) return { id, label, verdict: "NOT_MEASURED", detail: "마스킹 리포트 없음(npm run eval:mask)" };
  const measured = `영역 ${g.regions}개, 누락 ${g.misses}건, 워커 거부 ${g.rejected}건`;
  // 누락은 1건이라도 나오면 표본 수와 상관없이 미달(NFR-02).
  if (g.misses > 0) return { id, label, verdict: "FAIL", detail: measured };
  if (g.regions < minRegions) return { id, label, verdict: "NOT_MEASURED", detail: `${measured} (${minRegions}개 필요)` };
  return { id, label, verdict: "PASS", detail: measured };
}

export function judgeGate(inputs: GateInputs): GateCriterion[] {
  const r = GATE_RULES;
  return [
    accuracyCriterion("AC-F01-5①", `합성 test critical 점추정 ≥ ${r.syntheticMinRate * 100}%`, inputs.accuracy, (a) => a.syntheticTest, r.syntheticMinRate, r.syntheticMinDocs),
    accuracyCriterion("AC-F01-5②", `실촬영(D-11b) critical 점추정 ≥ ${r.photoMinRate * 100}%`, inputs.accuracy, (a) => a.photo, r.photoMinRate, r.photoMinDocs),
    maskingCriterion("NFR-02 D-12", `합성 마스킹 표본 ${r.syntheticMaskRegions}개 누락 0건`, inputs.masking?.synthetic ?? null, r.syntheticMaskRegions),
    maskingCriterion("NFR-02 D-12b", `실촬영 식별자 영역 ${r.photoMaskRegions}개 누락 0건`, inputs.masking?.photo ?? null, r.photoMaskRegions),
  ];
}

/** 하나라도 FAIL이면 FAIL, 아니면 하나라도 NOT_MEASURED면 NOT_MEASURED, 모두 PASS일 때만 PASS. */
export function overallVerdict(criteria: readonly GateCriterion[]): Verdict {
  if (criteria.some((c) => c.verdict === "FAIL")) return "FAIL";
  if (criteria.some((c) => c.verdict === "NOT_MEASURED")) return "NOT_MEASURED";
  return "PASS";
}

export function gateMarkdown(criteria: readonly GateCriterion[]): string {
  return (
    [
      "| 기준 | 내용 | 판정 | 근거 |",
      "|------|------|------|------|",
      ...criteria.map((c) => `| ${c.id} | ${c.label} | ${c.verdict} | ${c.detail} |`),
      "",
      `종합: ${overallVerdict(criteria)}`,
    ].join("\n") + "\n"
  );
}
