// [MVP 전용 — 0b B-0에서 삭제] 시연 저장소 상태 파일(.data/demo-store.json) 읽기·쓰기.
// `npm run seed`가 이 파일을 다시 만들고, 앱은 파일이 바뀌면 다시 읽는다(서버 재시작 불필요).
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DemoStore } from "@/lib/data/types";

export const SEED_FILE = join(process.cwd(), "seed", "demo.json");
export const STORE_FILE = join(process.cwd(), ".data", "demo-store.json");

export class DemoStoreMissingError extends Error {
  constructor() {
    super("시연 데이터가 없습니다. `npm run seed`를 먼저 실행하세요.");
    this.name = "DemoStoreMissingError";
  }
}

let cache: { mtimeMs: number; store: DemoStore } | null = null;

export function writeStoreFile(store: DemoStore, file = STORE_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}

/** 파일이 바뀌었을 때만 다시 읽는다. 같은 객체를 돌려주므로 쓰기는 메모리에 바로 반영된다. */
export function loadStoreFile(file = STORE_FILE): DemoStore {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(file).mtimeMs;
  } catch {
    throw new DemoStoreMissingError();
  }
  if (!cache || cache.mtimeMs !== mtimeMs) {
    cache = { mtimeMs, store: JSON.parse(readFileSync(file, "utf8")) as DemoStore };
  }
  return cache.store;
}

/** 쓰기 뒤 저장. 저장한 파일 시각을 캐시에 맞춰 다시 읽지 않게 한다. */
export function persistStoreFile(store: DemoStore, file = STORE_FILE): void {
  writeStoreFile(store, file);
  cache = { mtimeMs: statSync(file).mtimeMs, store };
}
