// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] `npx tsx scripts/verify-s03.ts`
// /dev/s03 화면이 저장한 결과(.data/s03)를 서버(sharp)에서 다시 읽어 S-03 통과 기준과 AC-F01-18을 확인한다.
// S-03: 회전 사진·PDF가 바로 선 정규화 JPEG가 되고, 가린 좌표가 서버에서 읽은 결과와 ±1px 안에서 맞는다(9.2).
// AC-F01-18: 손대지 않고 보낸 표준 처방전의 업로드 요청이 칠한 JPEG 1개와 좌표뿐이고, EXIF가 없으며 주민등록번호 칸이 단색.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { DemoStore } from "@/lib/data/types";
import { hasApp1Segment } from "@/lib/upload/limits";

const root = process.cwd();
const S03 = join(root, ".data", "s03");
const SAMPLES = join(root, ".data", "samples");

type Region = { kind: string; x: number; y: number; w: number; h: number };
type Result = { sample: string; pageNo: number; width: number; height: number; markerRed: boolean; regions: Region[]; error: string | null; ms: number };
type Sample = { file: string; kind: string; pages: number; upright: { width: number; height: number } };

type Gray = { data: Buffer; width: number; height: number };
const at = (g: Gray, x: number, y: number) => g.data[y * g.width + x];
const DARK = 128;

async function gray(file: string): Promise<Gray> {
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** 가림 칸의 네 변이 선언 좌표와 ±1px 안에 있는지, 안쪽(2px 들여)이 모두 검정(≤40)인지. */
function checkRegion(g: Gray, r: Region): string | null {
  const cy = Math.round(r.y + r.h / 2);
  const cx = Math.round(r.x + r.w / 2);
  const firstDark = (from: number, to: number, f: (i: number) => number) => {
    for (let i = from; i <= to; i += 1) if (f(i) < DARK) return i;
    return -1;
  };
  const lastDark = (from: number, to: number, f: (i: number) => number) => {
    for (let i = to; i >= from; i -= 1) if (f(i) < DARK) return i;
    return -1;
  };
  const row = (x: number) => at(g, Math.min(Math.max(x, 0), g.width - 1), cy);
  const col = (y: number) => at(g, cx, Math.min(Math.max(y, 0), g.height - 1));
  const edges = {
    left: firstDark(r.x - 4, r.x + 4, row) - r.x,
    right: lastDark(r.x + r.w - 5, r.x + r.w + 3, row) - (r.x + r.w - 1),
    top: firstDark(r.y - 4, r.y + 4, col) - r.y,
    bottom: lastDark(r.y + r.h - 5, r.y + r.h + 3, col) - (r.y + r.h - 1),
  };
  const off = Object.entries(edges).filter(([, d]) => Math.abs(d) > 1);
  if (off.length) return `${r.kind} 변 어긋남 ${off.map(([k, d]) => `${k}${d > 0 ? "+" : ""}${d}`).join(",")}`;
  let bad = 0;
  let total = 0;
  for (let y = r.y + 2; y < r.y + r.h - 2; y += 1) {
    for (let x = r.x + 2; x < r.x + r.w - 2; x += 1) {
      total += 1;
      if (at(g, x, y) > 40) bad += 1;
    }
  }
  return bad > 0 ? `${r.kind} 안쪽 단색 아님(${bad}/${total})` : null;
}

async function verifyS03(): Promise<boolean> {
  const results: Result[] = readFileSync(join(S03, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const manifest: Sample[] = JSON.parse(readFileSync(join(SAMPLES, "manifest.json"), "utf8"));
  let allOk = true;
  console.log("S-03 결과(서버 sharp로 다시 확인)");
  for (const s of manifest) {
    const rows = results.filter((r) => r.sample === s.file);
    const problems: string[] = [];
    if (s.kind === "pdf_limit") {
      if (!(rows.length === 1 && rows[0].error === "too_many_pages")) problems.push("11쪽 PDF가 거부되지 않음");
    } else {
      if (rows.length !== s.pages) problems.push(`페이지 ${rows.length}/${s.pages}`);
      for (const r of rows) {
        if (r.error) {
          problems.push(`${r.pageNo}쪽 오류 ${r.error}`);
          continue;
        }
        const file = join(S03, `${r.sample}-p${r.pageNo}.jpg`);
        const bytes = new Uint8Array(readFileSync(file));
        const meta = await sharp(file).metadata();
        if (meta.width !== r.width || meta.height !== r.height) problems.push(`${r.pageNo}쪽 크기 브라우저 ${r.width}×${r.height} ≠ 서버 ${meta.width}×${meta.height}`);
        if (Math.abs(r.width - s.upright.width) > 1 || Math.abs(r.height - s.upright.height) > 1) problems.push(`${r.pageNo}쪽 바로 선 크기 아님 ${r.width}×${r.height}`);
        if (hasApp1Segment(bytes)) problems.push(`${r.pageNo}쪽 EXIF(APP1) 남음`);
        const { data } = await sharp(file).extract({ left: 20, top: 20, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
        if (!(r.markerRed && data[0] > 180 && data[1] < 70 && data[2] < 70)) problems.push(`${r.pageNo}쪽 방향 표시가 왼쪽 위에 없음`);
        const g = await gray(file);
        for (const region of r.regions) {
          const p = checkRegion(g, region);
          if (p) problems.push(`${r.pageNo}쪽 ${p}`);
        }
      }
    }
    const ms = rows.map((r) => r.ms).join("/");
    console.log(`  ${problems.length ? "실패" : "통과"}  ${s.file.padEnd(18)} ${s.kind.padEnd(9)} 쪽 ${rows.length} · ${ms}ms${problems.length ? ` · ${problems.join("; ")}` : ""}`);
    if (problems.length) allOk = false;
  }
  return allOk;
}

async function verifyAc18(): Promise<boolean | null> {
  const logFile = join(root, ".data", "upload-log.jsonl");
  const storeFile = join(root, ".data", "demo-store.json");
  if (!existsSync(logFile)) return null;
  const log = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)) as {
    documentId: string;
    pageNo: number;
    fields: { name: string; type: string; bytes: number }[];
    sha256: string;
  }[];
  const last = log.at(-1)!;
  const store = JSON.parse(readFileSync(storeFile, "utf8")) as DemoStore;
  const doc = store.documents.find((d) => d.id === last.documentId);
  const page = store.document_pages?.find((p) => p.document_id === last.documentId && p.page_no === 1);
  const original = createHash("sha256").update(readFileSync(join(SAMPLES, "rx-template.jpg"))).digest("hex");
  const problems: string[] = [];
  const entries = log.filter((e) => e.documentId === last.documentId);
  for (const e of entries) {
    const names = e.fields.map((f) => `${f.name}:${f.type}`).join(",");
    if (names !== "file:image/jpeg,meta:text") problems.push(`요청 필드 ${names}`);
    if (e.sha256 === original) problems.push("원본 파일 바이트와 같은 업로드");
  }
  if (!doc || doc.status !== "verifying") problems.push(`서류 상태 ${doc?.status}`);
  if (!page) problems.push("document_pages 행 없음");
  else {
    const file = join(root, ".data", "storage", "documents", page.storage_path);
    const bytes = new Uint8Array(readFileSync(file));
    if (hasApp1Segment(bytes)) problems.push("저장된 파일에 EXIF(APP1)");
    const g = await gray(file);
    const rrn = page.mask_regions.find((r) => r.kind === "rrn");
    if (!rrn) problems.push("주민등록번호 영역 없음");
    for (const r of page.mask_regions) {
      const p = checkRegion(g, r);
      if (p) problems.push(p);
    }
    console.log(`AC-F01-18 문서 ${doc?.id} · 요청 ${entries.length}건 · 영역 ${page.mask_regions.map((r) => r.kind).join(",")} · 템플릿 ${page.template_id}`);
  }
  console.log(`  ${problems.length ? "실패" : "통과"}  AC-F01-18${problems.length ? ` · ${problems.join("; ")}` : ""}`);
  return problems.length === 0;
}

const s03 = await verifyS03();
const ac18 = await verifyAc18();
console.log(`\nS-03(PDF·회전): ${s03 ? "통과" : "실패"} · HEIC: 샘플 없음(인코더 없음, 실제 HEIC 파일로 따로 확인) · AC-F01-18: ${ac18 === null ? "실행 안 함" : ac18 ? "통과" : "실패"}`);
process.exit(s03 && ac18 !== false ? 0 : 1);
