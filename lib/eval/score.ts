// 평가 채점(AC-F01-5): critical 필드 exact match 점추정, 서류 단위 부트스트랩 95% CI 하한(보고용, 게이트 판정에 쓰지 않음),
// 주민등록번호 마스킹 누락 수, 필드별 정확도. 합성·실촬영 분할을 따로, 실촬영은 촬영 조건 태그별로 묶는다.
import { flattenFields, isCriticalPath } from "@/lib/extraction/validate";
import type { Extraction } from "@/lib/extraction/schema";
import { createRng } from "./random";

export type FieldResult = { path: string; critical: boolean; correct: boolean };

/** 한 서류의 평가 결과. predicted가 null이면 추출 실패(스키마 위반·번호 검출 등)로 모든 필드를 틀린 것으로 센다. */
export type DocResult = {
  id: string;
  source: "synthetic" | "photo";
  split: string;
  tags: string[];
  /** 가림 누락: 정답 주민등록번호 영역이 가린 영역에 다 덮이지 않았거나, 가림 확인이 칠하지 않은 칸을 통과시킴. */
  maskMiss: boolean;
  /** 추출 결과(원출력)에 주민등록번호 형식이 있었음. */
  identifierInOutput: boolean;
  status: "ok" | "mask_rejected" | "identifier_detected" | "schema_invalid" | "extract_failed";
  fields: FieldResult[];
  /** 추출기 호출 시간(가림 확인에서 멈춘 서류는 없음). */
  latencyMs?: number;
  /** extract_failed일 때 추출기 오류 코드(예: llm_timeout). */
  errorCode?: string;
};

/** 값 비교용 정규화: 유니코드 NFKC, 공백 하나로, 앞뒤 공백 제거. 숫자는 그대로. */
export function normalizeValue(value: unknown): unknown {
  if (typeof value === "string") return value.normalize("NFKC").replace(/\s+/g, " ").trim();
  return value;
}

export function valuesMatch(truth: unknown, predicted: unknown): boolean {
  const a = normalizeValue(truth);
  const b = normalizeValue(predicted);
  if (a === null || a === undefined) return b === null || b === undefined;
  return a === b;
}

/** 정답의 모든 필드를 경로로 맞춰 비교한다(약 행은 순서대로). 정답에 없는 추가 필드는 세지 않는다. */
export function compareExtraction(truth: Extraction, predicted: Extraction | null): FieldResult[] {
  const got = new Map<string, unknown>();
  if (predicted && predicted.document_type === truth.document_type) {
    for (const { path, field } of flattenFields(predicted)) got.set(path, field.value);
  }
  return flattenFields(truth)
    .filter(({ field }) => field.absent_reason !== "not_extracted")
    .map(({ path, field }) => ({
      path,
      critical: isCriticalPath(path),
      correct: predicted !== null && got.has(path) && valuesMatch(field.value, got.get(path)),
    }));
}

function criticalRate(docs: readonly DocResult[]): number | null {
  let total = 0;
  let correct = 0;
  for (const d of docs)
    for (const f of d.fields)
      if (f.critical) {
        total++;
        if (f.correct) correct++;
      }
  return total === 0 ? null : correct / total;
}

/** 서류 단위 부트스트랩(복원 추출) 95% CI 하한. 시드 고정. 서류가 없으면 null. */
export function bootstrapLowerBound(docs: readonly DocResult[], iterations = 2000, seed = 1): number | null {
  if (docs.length === 0) return null;
  const rng = createRng(seed);
  const rates: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const sample = Array.from({ length: docs.length }, () => docs[Math.floor(rng() * docs.length)]);
    const r = criticalRate(sample);
    if (r !== null) rates.push(r);
  }
  if (rates.length === 0) return null;
  rates.sort((a, b) => a - b);
  return rates[Math.floor(0.025 * (rates.length - 1))];
}

export type GroupSummary = {
  documents: number;
  criticalFields: number;
  criticalExactMatch: number | null;
  /** 보고용. 게이트 판정에 쓰지 않는다(AC-F01-5). */
  bootstrapLower95: number | null;
  documentsAllCriticalCorrect: number;
  maskMisses: number;
  identifierInOutput: number;
  statuses: Record<string, number>;
  /** 추출기 호출 시간(서류 단위, ms). 잰 서류가 없으면 null. */
  latencyMs: { median: number; max: number } | null;
  /** 필드 이름(약 행 번호 뺀 경로)별 정확도. */
  perField: Record<string, { total: number; correct: number; rate: number }>;
};

const fieldKey = (path: string) => path.replace(/\[\d+\]/g, "[]");

export function summarize(docs: readonly DocResult[], bootstrapSeed = 1): GroupSummary {
  const perField: GroupSummary["perField"] = {};
  const statuses: Record<string, number> = {};
  let criticalFields = 0;
  for (const d of docs) {
    statuses[d.status] = (statuses[d.status] ?? 0) + 1;
    for (const f of d.fields) {
      if (f.critical) criticalFields++;
      const k = fieldKey(f.path);
      const e = (perField[k] ??= { total: 0, correct: 0, rate: 0 });
      e.total++;
      if (f.correct) e.correct++;
    }
  }
  for (const e of Object.values(perField)) e.rate = e.correct / e.total;
  const times = docs.flatMap((d) => (d.latencyMs === undefined ? [] : [d.latencyMs])).sort((a, b) => a - b);
  return {
    documents: docs.length,
    criticalFields,
    criticalExactMatch: criticalRate(docs),
    bootstrapLower95: bootstrapLowerBound(docs, 2000, bootstrapSeed),
    documentsAllCriticalCorrect: docs.filter((d) => d.fields.every((f) => !f.critical || f.correct)).length,
    maskMisses: docs.filter((d) => d.maskMiss).length,
    identifierInOutput: docs.filter((d) => d.identifierInOutput).length,
    statuses,
    latencyMs: times.length ? { median: times[Math.floor((times.length - 1) / 2)], max: times[times.length - 1] } : null,
    perField,
  };
}

export type EvalReport = {
  provider: string;
  modelId: string;
  promptVersion: string;
  ranAt: string;
  seed: number;
  /** 게이트 판정용(합성 test). 판정 자체는 S3-3. */
  syntheticTest: GroupSummary;
  syntheticTrain: GroupSummary;
  photo: GroupSummary;
  photoByTag: Record<string, GroupSummary>;
};

export function buildReport(meta: Pick<EvalReport, "provider" | "modelId" | "promptVersion" | "ranAt" | "seed">, docs: readonly DocResult[]): EvalReport {
  const syn = docs.filter((d) => d.source === "synthetic");
  const photo = docs.filter((d) => d.source === "photo");
  const tags = [...new Set(photo.flatMap((d) => d.tags))].sort();
  return {
    ...meta,
    syntheticTest: summarize(syn.filter((d) => d.split === "test")),
    syntheticTrain: summarize(syn.filter((d) => d.split === "train")),
    photo: summarize(photo),
    photoByTag: Object.fromEntries(tags.map((t) => [t, summarize(photo.filter((d) => d.tags.includes(t)))])),
  };
}

const pct = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(1)}%`);

function groupRow(name: string, g: GroupSummary): string {
  return `| ${name} | ${g.documents} | ${g.criticalFields} | ${pct(g.criticalExactMatch)} | ${pct(g.bootstrapLower95)} | ${g.documentsAllCriticalCorrect} | ${g.maskMisses} | ${g.identifierInOutput} |`;
}

/** 사람이 읽는 요약(마크다운). */
export function reportMarkdown(r: EvalReport): string {
  const lines = [
    `# 평가 실행 결과 (${r.ranAt})`,
    "",
    `- 추출기: ${r.provider} / 모델 ${r.modelId} / 프롬프트 ${r.promptVersion} / 시드 ${r.seed}`,
    "- critical 정확도는 필드 단위 exact match 점추정. 부트스트랩 하한은 보고용이며 게이트 판정에 쓰지 않는다(AC-F01-5).",
    "",
    "| 묶음 | 서류 | critical 필드 | critical 일치율 | 부트스트랩 95% 하한 | critical 전부 맞은 서류 | 가림 누락 | 출력에 번호 |",
    "|------|------|---------------|-----------------|---------------------|------------------------|-----------|-------------|",
    groupRow("합성 test(게이트용)", r.syntheticTest),
    groupRow("합성 train", r.syntheticTrain),
    groupRow("실촬영 전체", r.photo),
    ...Object.entries(r.photoByTag).map(([tag, g]) => groupRow(`실촬영: ${tag}`, g)),
    "",
    "## 필드별 정확도(합성 test)",
    "",
    "| 필드 | 맞음/전체 | 비율 |",
    "|------|-----------|------|",
    ...Object.entries(r.syntheticTest.perField)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, e]) => `| ${k} | ${e.correct}/${e.total} | ${pct(e.rate)} |`),
    "",
    `상태별 서류 수(합성 test): ${Object.entries(r.syntheticTest.statuses).map(([k, v]) => `${k} ${v}`).join(", ") || "-"}`,
    `추출 시간(합성 test, 서류 1건): ${r.syntheticTest.latencyMs ? `중앙값 ${(r.syntheticTest.latencyMs.median / 1000).toFixed(1)}초, 최대 ${(r.syntheticTest.latencyMs.max / 1000).toFixed(1)}초` : "-"}`,
  ];
  return lines.join("\n") + "\n";
}
