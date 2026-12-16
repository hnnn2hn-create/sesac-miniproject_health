// `npm run verify:s04`: S1-4 픽셀 기준값 측정과 S-02(처리 시간) 측정. 결과를 docs/verification/S1-4.md에 옮겨 적는다.
// 먼저 `npm run samples`로 .data/samples의 가상 처방전(실제 개인정보 없음)을 만든다.
// ① 가상 처방전 5장을 기기처럼 칠하고(#000) JPEG로 다시 인코딩해 주민등록번호·이름 칸의 밝기 평균·표준편차를 잰다.
//    같은 칸을 칠하지 않았을 때, 빈 종이일 때와 비교해 기준(MASK_PIXEL_RULE)이 둘을 가르는지 본다.
// ② 10쪽 서류를 시연 저장소에 올리고 워커 1회 실행으로 끝까지 처리하는 시간을 잰다(쪽당 시간, S-02).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { boxStats, decodeGrey, isPainted, MASK_PIXEL_RULE } from "@/lib/worker/mask-check";
import { runWorker } from "@/lib/worker/run";

const SAMPLES_DIR = join(process.cwd(), ".data", "samples");
type Box = { x: number; y: number; w: number; h: number };
const FILES = ["rot-1-o6.jpg", "rot-2-o3.jpg", "rot-3-o8.jpg", "rot-4-o6.jpg", "rot-5-o8.jpg"];

async function upright(file: string) {
  const path = join(SAMPLES_DIR, file);
  if (!existsSync(path)) throw new Error(`${path}가 없습니다. 먼저 npm run samples를 실행하세요.`);
  const { data, info } = await sharp(readFileSync(path)).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function encode(img: { data: Buffer; width: number; height: number }, paint: Box[], quality: number) {
  const px = Buffer.from(img.data);
  for (const b of paint) {
    for (let y = b.y; y < b.y + b.h; y += 1) px.fill(0, (y * img.width + b.x) * 3, (y * img.width + b.x + b.w) * 3);
  }
  return new Uint8Array(
    await sharp(px, { raw: { width: img.width, height: img.height, channels: 3 } }).jpeg({ quality }).toBuffer(),
  );
}

const fmt = (n: number) => n.toFixed(2);
type Row = { label: string; mean: number; stdev: number; painted: boolean };

async function measureThresholds() {
  const rows: Row[] = [];
  const bucket: Record<string, { mean: number[]; stdev: number[]; pass: number; n: number }> = {};
  const add = (label: string, s: { mean: number; stdev: number }) => {
    const b = (bucket[label] ??= { mean: [], stdev: [], pass: 0, n: 0 });
    b.mean.push(s.mean);
    b.stdev.push(s.stdev);
    b.n += 1;
    if (isPainted(s)) b.pass += 1;
    rows.push({ label, ...s, painted: isPainted(s) });
  };
  for (const file of FILES) {
    const img = await upright(file);
    const [rrn, name] = templateRegions(KR_PRESCRIPTION_V1, img.width, img.height);
    const blank: Box = { x: Math.round(img.width * 0.3), y: Math.round(img.height * 0.82), w: rrn.w, h: rrn.h };
    for (const q of [90, 70, 50]) {
      const painted = await decodeGrey(await encode(img, [rrn, name], q));
      add(`칠함 · 주민등록번호 칸 · JPEG ${q}`, boxStats(painted, rrn));
      add(`칠함 · 이름 칸 · JPEG ${q}`, boxStats(painted, name));
    }
    const raw = await decodeGrey(await encode(img, [], 90));
    add("안 칠함 · 주민등록번호 칸", boxStats(raw, rrn));
    add("안 칠함 · 이름 칸", boxStats(raw, name));
    add("안 칠함 · 빈 종이", boxStats(raw, blank));
    // 칸의 왼쪽 80%만 칠해 번호 끝자리가 보이는 경우
    const partial = await decodeGrey(await encode(img, [{ ...rrn, w: Math.round(rrn.w * 0.8) }], 90));
    add("안 칠함 · 주민등록번호 칸 왼쪽 80%만 칠함", boxStats(partial, rrn));
    // 가장자리를 재지 않으면(inset 0) 압축 번짐이 얼마나 섞이는지
    const edge = await decodeGrey(await encode(img, [rrn, name], 90));
    add("칠함 · 주민등록번호 칸 · 가장자리 포함(inset 0)", boxStats(edge, rrn, 0));
  }
  console.log(`\n## 픽셀 기준 측정(가상 처방전 ${FILES.length}장, 회색조 0~255)`);
  console.log(`기준: 평균 ≤ ${MASK_PIXEL_RULE.maxMean}, 표준편차 ≤ ${MASK_PIXEL_RULE.maxStdev}, 안쪽 ${MASK_PIXEL_RULE.insetPx}px만 측정\n`);
  console.log("| 경우 | 평균(최소~최대) | 표준편차(최소~최대) | 칠함 판정 |");
  console.log("|---|---|---|---|");
  for (const [label, b] of Object.entries(bucket)) {
    const range = (xs: number[]) => `${fmt(Math.min(...xs))}~${fmt(Math.max(...xs))}`;
    console.log(`| ${label} | ${range(b.mean)} | ${range(b.stdev)} | ${b.pass}/${b.n} |`);
  }
  return rows;
}

async function measureWorker() {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const built = buildStore(seed, "2026-12-15");
  if (!built.ok) throw new Error(built.errors.join("\n"));
  const store = built.store;
  const objects = createMemoryObjectStore();
  const repo = createMemoryRepository(store, { objects });
  const backend = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects });

  const pages: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  for (let i = 0; i < 10; i += 1) {
    const img = await upright(FILES[i % FILES.length]);
    width = img.width;
    height = img.height;
    const regions = templateRegions(KR_PRESCRIPTION_V1, img.width, img.height);
    pages.push(await encode(img, regions, 90));
  }
  const regions = templateRegions(KR_PRESCRIPTION_V1, width, height).map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h }));
  const doc = await repo.createUploadDocument("p-youngsoo", "prescription");
  for (const [i, jpeg] of pages.entries()) {
    await repo.putDocumentPage(
      doc.id,
      { page_no: i + 1, mask_regions: regions, template_id: KR_PRESCRIPTION_V1.id, no_identifier_confirmed: false, mask_confirmed_at: new Date().toISOString(), sha256: "0".repeat(64), width_px: width, height_px: height },
      jpeg,
    );
  }
  const tEnqueue = performance.now();
  await repo.enqueueMaskCheck(doc.id, pages.length);
  const enqueueMs = performance.now() - tEnqueue;

  const t0 = performance.now();
  const logs = await runWorker(backend);
  const totalMs = performance.now() - t0;
  const per = logs.map((l) => l.ms).sort((a, b) => a - b);
  const status = store.documents.find((d) => d.id === doc.id)?.status;
  const extractJobs = (store.jobs ?? []).filter((j) => j.document_id === doc.id && j.kind === "extract").length;

  console.log(`\n## S-02 처리 시간(이 PC, 10쪽 ${width}×${height} 서류, 워커 1회 실행)\n`);
  console.log("| 항목 | 값 |");
  console.log("|---|---|");
  console.log(`| enqueue(작업 등록) | ${enqueueMs.toFixed(1)} ms |`);
  console.log(`| 워커 1회 실행 처리 수 | ${logs.length}건 (${logs.map((l) => l.outcome).join(", ")}) |`);
  console.log(`| 전체 | ${totalMs.toFixed(0)} ms |`);
  console.log(`| 쪽당(최소 / 중앙 / 최대) | ${per[0]} / ${per[Math.floor(per.length / 2)]} / ${per[per.length - 1]} ms |`);
  console.log(`| 끝난 뒤 서류 상태 / 추출 작업 | ${status} / ${extractJobs}건 |`);
}

const rows = await measureThresholds();
const wrong = rows.filter((r) => !r.label.includes("inset 0") && r.label.startsWith("안 칠함") === r.painted);
await measureWorker();
console.log(wrong.length === 0 ? "\n판정: 기준이 칠한 칸과 안 칠한 칸을 모두 맞게 가름" : `\n판정 오류 ${wrong.length}건`);
if (wrong.length > 0) process.exitCode = 1;
