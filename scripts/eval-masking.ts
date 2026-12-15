// `npm run eval:mask`: 마스킹 누락 측정(S3-3, NFR-02). 비용 없음(모델 호출 없음).
// 합성(D-12): eval/synthetic 60장 × 변형 5개 = 주민등록번호 영역 300개.
// 실촬영(D-12b): eval/photo/manifest.json의 rrn_boxes + eval/photo/masking/manifest.json의 identifier_boxes(있을 때만).
// 결과는 eval/reports/<시각>-masking.json·.md(저장소에 올리지 않음). `npm run gate`가 읽는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { buildMaskingReport, maskingMarkdown, measureRegions, measureSyntheticVariant, MASKING_VARIANTS, type MaskRegionDecl, type RegionResult } from "@/lib/eval/masking";
import type { Box } from "@/lib/eval/render";
import type { PrintedForm } from "@/lib/eval/synth";

const EVAL_DIR = join(process.cwd(), "eval");

type PhotoEntry = { id: string; file: string; tags: string[]; rrn_boxes?: Box[]; identifier_boxes?: (Box & { kind?: string })[]; mask_regions: MaskRegionDecl[] };

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

async function photoResults(dir: string, boxesOf: (p: PhotoEntry) => Box[]): Promise<RegionResult[]> {
  const manifestPath = join(dir, "manifest.json");
  if (!existsSync(manifestPath)) return [];
  const { photos } = readJson<{ photos: PhotoEntry[] }>(manifestPath);
  const out: RegionResult[] = [];
  for (const p of photos) {
    const { data, info } = await sharp(readFileSync(join(dir, p.file))).rotate().jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
    out.push(
      ...(await measureRegions({
        id: p.id,
        source: "photo",
        tags: p.tags,
        image: new Uint8Array(data),
        width: info.width,
        height: info.height,
        truthBoxes: boxesOf(p).map(({ x, y, w, h }) => ({ x, y, w, h })),
        maskRegions: p.mask_regions,
        templateId: null,
      })),
    );
  }
  return out;
}

async function main() {
  const manifestPath = join(EVAL_DIR, "synthetic", "manifest.json");
  if (!existsSync(manifestPath)) throw new Error("합성 평가셋이 없습니다. 먼저 npm run eval:gen 을 실행하세요.");
  const manifest = readJson<{ test: string[]; train: string[] }>(manifestPath);
  const ids = [...manifest.test, ...manifest.train];

  const results: RegionResult[] = [];
  for (const id of ids) {
    const { form } = readJson<{ form: PrintedForm }>(join(EVAL_DIR, "synthetic", "samples", `${id}.json`));
    for (let v = 0; v < MASKING_VARIANTS.length; v++) results.push(await measureSyntheticVariant(id, form, v));
  }
  results.push(...(await photoResults(join(EVAL_DIR, "photo"), (p) => p.rrn_boxes ?? [])));
  results.push(...(await photoResults(join(EVAL_DIR, "photo", "masking"), (p) => p.identifier_boxes ?? [])));

  const ranAt = new Date().toISOString();
  const report = buildMaskingReport(ranAt, results);
  const outDir = join(EVAL_DIR, "reports");
  mkdirSync(outDir, { recursive: true });
  const stem = `${ranAt.replace(/[:.]/g, "-")}-masking`;
  writeFileSync(join(outDir, `${stem}.json`), JSON.stringify({ report, regions: results }, null, 2) + "\n");
  const md = maskingMarkdown(report);
  writeFileSync(join(outDir, `${stem}.md`), md);
  console.log(md);
  for (const r of results.filter((x) => x.miss || !x.workerOk)) console.log(`- ${r.id}: 누락 ${r.miss}, 워커 ${r.workerReason ?? "통과"}`);
  console.log(`저장: eval/reports/${stem}.json · .md`);
}

main().catch((e) => {
  console.error(`실패: ${e instanceof Error ? e.message : "unknown"}`);
  process.exit(1);
});
