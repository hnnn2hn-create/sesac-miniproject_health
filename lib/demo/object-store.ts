// [MVP 전용 — 0b B-0에서 삭제] documents 버킷 대신 내 컴퓨터 폴더(.data/storage/documents)에 칠한 이미지를 둔다.
// 경로는 저장소가 만든 {profile_id}/{document_id}/{page}.jpg뿐이지만, 폴더 밖으로 나가는 경로는 다시 막는다.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import type { ObjectStore } from "@/lib/data/repository";

export const STORAGE_DIR = join(process.cwd(), ".data", "storage", "documents");

export function resolveObjectPath(path: string, root = STORAGE_DIR): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("저장 경로가 올바르지 않습니다.");
  return full;
}

export function createFileObjectStore(root = STORAGE_DIR): ObjectStore {
  return {
    async put(path, bytes) {
      const full = resolveObjectPath(path, root);
      mkdirSync(dirname(full), { recursive: true });
      // 같은 경로 덮어쓰기 금지(Storage upsert 없음)
      writeFileSync(full, bytes, { flag: "wx" });
    },
    async has(path) {
      return existsSync(resolveObjectPath(path, root));
    },
    async get(path) {
      const full = resolveObjectPath(path, root);
      return existsSync(full) ? new Uint8Array(readFileSync(full)) : null;
    },
    async remove(path) {
      rmSync(resolveObjectPath(path, root), { force: true });
    },
  };
}
