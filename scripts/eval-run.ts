// `npm run eval -- [--split test|train|all] [--limit N] [--max-minutes M] [--provider fake|ollama|anthropic --confirm-paid]`: 평가셋 실행기(S2-4, AC-F01-5).
// 기본은 무료 가짜 추출기(fake-noisy)다. 정답을 조금씩 흔들어 돌려주므로 파이프라인 점검용이며 모델 정확도가 아니다.
// ollama는 무료 로컬 AI(2026-12-16 사용자 결정)로 실제 모델 정확도를 잰다. OLLAMA_URL·OLLAMA_MODEL·OLLAMA_TIMEOUT_MS를 읽는다(없으면 기본값).
// 실제 모델(anthropic)은 비용이 생겨 사용자 결정(2026-12-15)으로 실행하지 않는다. 쓰려면 --provider anthropic과 --confirm-paid를 함께 줘야 한다.
// 결과는 eval/reports/<시각>-<추출기>.json·.md(저장소에 올리지 않음). 진행 중에는 서류마다 .progress.jsonl에 한 줄씩 남긴다(오래 걸리는 로컬 실행용).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { Extractor } from "@/lib/extraction/provider";
import type { Extraction } from "@/lib/extraction/schema";
import { createNoisyFakeExtractor } from "@/lib/eval/noisy-fake";
import { FORM_H, FORM_W, renderForm, rrnTextBox, templateMaskRegions, type Box } from "@/lib/eval/render";
import { evaluateOne, SYNTHETIC_TEMPLATE_ID, type EvalInput } from "@/lib/eval/run";
import { buildReport, reportMarkdown, type DocResult } from "@/lib/eval/score";
import { EVAL_SEED, type PrintedForm } from "@/lib/eval/synth";

const EVAL_DIR = join(process.cwd(), "eval");

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

type SampleFile = { id: string; split: "test" | "train"; form: PrintedForm; truth: Extraction };

type PhotoEntry = {
  id: string;
  file: string;
  truth: string;
  phone?: string;
  tags: string[];
  rrn_boxes: Box[];
  mask_regions: (Box & { kind: "rrn" | "name" | "manual" })[];
};

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

async function extractorFactory(provider: string): Promise<(truth: Extraction, id: string) => Extractor> {
  if (provider === "fake") return (truth, id) => createNoisyFakeExtractor(truth, id, EVAL_SEED);
  if (provider === "ollama") {
    const { createOllamaExtractor, ollamaConfigFromEnv, OLLAMA_DEFAULT_MODEL } = await import("@/lib/extraction/ollama");
    const config = ollamaConfigFromEnv(process.env, OLLAMA_DEFAULT_MODEL);
    if (!config) throw new Error("OLLAMA_MODEL이 없습니다.");
    console.log(`ollama: ${config.url} / ${config.model} / 시간 제한 ${config.timeoutMs / 1000}초`);
    const shared = createOllamaExtractor(config);
    return () => shared;
  }
  if (provider === "anthropic") {
    if (!process.argv.includes("--confirm-paid")) {
      throw new Error("anthropic은 비용이 생깁니다. 사용자 결정으로 실행하지 않습니다(--confirm-paid 없이는 거부).");
    }
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY가 없습니다.");
    const { createAnthropicExtractor } = await import("@/lib/extraction/anthropic");
    const shared = createAnthropicExtractor(key);
    return () => shared;
  }
  throw new Error(`알 수 없는 추출기: ${provider}`);
}

async function syntheticInputs(split: string): Promise<EvalInput[]> {
  const manifestPath = join(EVAL_DIR, "synthetic", "manifest.json");
  if (!existsSync(manifestPath)) throw new Error("합성 평가셋이 없습니다. 먼저 npm run eval:gen 을 실행하세요.");
  const manifest = readJson<{ test: string[]; train: string[] }>(manifestPath);
  const ids = split === "all" ? [...manifest.test, ...manifest.train] : split === "train" ? manifest.train : manifest.test;
  const inputs: EvalInput[] = [];
  for (const id of ids) {
    const s = readJson<SampleFile>(join(EVAL_DIR, "synthetic", "samples", `${id}.json`));
    inputs.push({
      id,
      source: "synthetic",
      split: s.split,
      tags: [],
      image: new Uint8Array(await renderForm(s.form)),
      width: FORM_W,
      height: FORM_H,
      rrnBoxes: [rrnTextBox(s.form.rrn)],
      maskRegions: templateMaskRegions().map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h })),
      templateId: SYNTHETIC_TEMPLATE_ID,
      truth: s.truth,
    });
  }
  return inputs;
}

/** 실촬영 분할(D-11b): eval/photo/manifest.json이 있을 때만. 사진은 저장소 eval/photo/에 둔다. */
async function photoInputs(): Promise<EvalInput[]> {
  const manifestPath = join(EVAL_DIR, "photo", "manifest.json");
  if (!existsSync(manifestPath)) return [];
  const { photos } = readJson<{ photos: PhotoEntry[] }>(manifestPath);
  const inputs: EvalInput[] = [];
  for (const p of photos) {
    const truth = readJson<SampleFile>(join(EVAL_DIR, "synthetic", "samples", `${p.truth}.json`)).truth;
    const img = sharp(readFileSync(join(EVAL_DIR, "photo", p.file))).rotate();
    const { data, info } = await img.jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
    inputs.push({
      id: p.id,
      source: "photo",
      split: "photo",
      tags: p.tags,
      image: new Uint8Array(data),
      width: info.width,
      height: info.height,
      rrnBoxes: p.rrn_boxes,
      maskRegions: p.mask_regions,
      templateId: null,
      truth,
    });
  }
  return inputs;
}

async function main() {
  const provider = arg("--provider") ?? "fake";
  const split = arg("--split") ?? "all";
  const limitArg = arg("--limit");
  const limit = limitArg === null ? Infinity : Number(limitArg);
  if (!(limit > 0)) throw new Error("--limit은 1 이상의 수입니다.");
  const makeExtractor = await extractorFactory(provider);
  const inputs = [...(await syntheticInputs(split)), ...(await photoInputs())].slice(0, limit);

  const startedAt = new Date().toISOString();
  const outDir = join(EVAL_DIR, "reports");
  mkdirSync(outDir, { recursive: true });
  const progressPath = join(outDir, `${startedAt.replace(/[:.]/g, "-")}-${provider}.progress.jsonl`);
  const docs: DocResult[] = [];
  let modelId = provider;
  let promptVersion = "-";
  const maxMinutes = Number(arg("--max-minutes") ?? Infinity);
  const t0 = Date.now();
  for (const input of inputs) {
    // 시간 상자(로컬 CPU 실행용): 넘으면 새 서류를 시작하지 않는다. 리포트의 서류 수(n)가 실제로 잰 수다.
    if (Date.now() - t0 > maxMinutes * 60_000) {
      console.log(`--max-minutes ${maxMinutes} 도달: ${docs.length}/${inputs.length}건에서 멈춤`);
      break;
    }
    const extractor = makeExtractor(input.truth, input.id);
    modelId = extractor.modelId;
    promptVersion = extractor.promptVersion;
    const doc = await evaluateOne(input, extractor);
    docs.push(doc);
    appendFileSync(progressPath, JSON.stringify(doc) + "\n");
    if (provider !== "fake") {
      const critical = doc.fields.filter((f) => f.critical);
      const ms = doc.latencyMs === undefined ? "-" : `${(doc.latencyMs / 1000).toFixed(1)}s`;
      console.log(`[${docs.length}/${inputs.length}] ${doc.id} ${doc.status}${doc.errorCode ? `(${doc.errorCode})` : ""} critical ${critical.filter((f) => f.correct).length}/${critical.length} ${ms}`);
    }
  }

  const ranAt = new Date().toISOString();
  const report = buildReport({ provider, modelId, promptVersion, ranAt, seed: EVAL_SEED }, docs);
  const stem = `${ranAt.replace(/[:.]/g, "-")}-${provider}`;
  writeFileSync(join(outDir, `${stem}.json`), JSON.stringify({ report, docs }, null, 2) + "\n");
  const md = reportMarkdown(report);
  writeFileSync(join(outDir, `${stem}.md`), md);
  console.log(md);
  console.log(`저장: eval/reports/${stem}.json · .md`);
}

main().catch((e) => {
  console.error(`실패: ${e instanceof Error ? e.message : "unknown"}`);
  process.exit(1);
});
