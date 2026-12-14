// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] npm run samples가 만든 가상 샘플(.data/samples) 목록과 파일 읽기.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const SAMPLES_DIR = join(process.cwd(), ".data", "samples");
export const S03_DIR = join(process.cwd(), ".data", "s03");

export type SampleEntry = {
  file: string;
  kind: "template" | "rotated" | "pdf" | "pdf_limit";
  pages: number;
  upright: { width: number; height: number };
  orientation?: number;
};

export function readManifest(): SampleEntry[] {
  const file = join(SAMPLES_DIR, "manifest.json");
  if (!existsSync(file)) return [];
  return JSON.parse(readFileSync(file, "utf8")) as SampleEntry[];
}

/** 목록에 있는 이름만 읽는다(경로 조작 방지). */
export function readSample(name: string): Buffer | null {
  if (!readManifest().some((s) => s.file === name)) return null;
  return readFileSync(join(SAMPLES_DIR, name));
}
