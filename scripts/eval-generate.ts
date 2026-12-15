// `npm run eval:gen -- [--drugs <식약처 CSV 경로>]`: 합성 처방전 평가셋(D-11) 60장을 만든다(test 40·train 20, 시드 고정).
// - eval/synthetic/manifest.json: 시드·약 목록 출처·분할(저장소에 올림)
// - eval/synthetic/samples/<id>.json: 인쇄 값(가상)과 정답(부록 A 1.3.0)(저장소에 올림)
// - eval/synthetic/images/<id>.jpg: 서식 이미지(다시 만들 수 있어 올리지 않음). 실촬영 분할(D-11b)용으로 인쇄할 때 쓴다.
// 약 목록 기본값은 심평원 약가마스터 표본(eval/drugs/hira-sample.csv, 공공데이터포털·공공누리 제1유형). 다른 목록은 --drugs로 넘긴다(eval/SOURCES.md).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { extractionSchema } from "@/lib/extraction/schema";
import { parseDrugCsv } from "@/lib/eval/drugs";
import { renderForm } from "@/lib/eval/render";
import { EVAL_SEED, generateSynthetic } from "@/lib/eval/synth";

const ROOT = join(process.cwd(), "eval", "synthetic");

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  const drugsPath = arg("--drugs") ?? join(process.cwd(), "eval", "drugs", "hira-sample.csv");
  const csv = readFileSync(drugsPath, "utf8");
  const drugs = parseDrugCsv(csv);
  const samples = generateSynthetic(drugs, EVAL_SEED);

  rmSync(join(ROOT, "samples"), { recursive: true, force: true });
  rmSync(join(ROOT, "images"), { recursive: true, force: true });
  mkdirSync(join(ROOT, "samples"), { recursive: true });
  mkdirSync(join(ROOT, "images"), { recursive: true });

  for (const s of samples) {
    const parsed = extractionSchema.safeParse(s.truth);
    if (!parsed.success) throw new Error(`${s.id} 정답이 스키마를 통과하지 못했습니다.`);
    writeFileSync(join(ROOT, "samples", `${s.id}.json`), JSON.stringify({ id: s.id, split: s.split, form: s.form, truth: s.truth }, null, 2) + "\n");
    writeFileSync(join(ROOT, "images", `${s.id}.jpg`), await renderForm(s.form));
  }

  const manifest = {
    note: "가상값 합성 처방전 평가셋(PRD D-11). 이름·주민등록번호·기관은 모두 가상값이다.",
    seed: EVAL_SEED,
    drugs_source: basename(drugsPath),
    drugs_sha256: createHash("sha256").update(csv).digest("hex"),
    drugs_count: drugs.length,
    total: samples.length,
    test: samples.filter((s) => s.split === "test").map((s) => s.id),
    train: samples.filter((s) => s.split === "train").map((s) => s.id),
  };
  writeFileSync(join(ROOT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`합성 평가셋 ${samples.length}장(test ${manifest.test.length}·train ${manifest.train.length}), 약 목록 ${drugs.length}개(${manifest.drugs_source})`);
}

main().catch((e) => {
  console.error(`실패: ${e instanceof Error ? e.message : "unknown"}`);
  process.exit(1);
});
