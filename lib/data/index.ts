import "server-only";
import { isDemoMode } from "@/lib/demo/mode";
import { loadStoreFile, persistStoreFile } from "@/lib/demo/store-file";
import { createMemoryRepository } from "./memory";
import type { Repository } from "./repository";

export { DataAccessError, type Repository } from "./repository";

/**
 * 화면용 저장소. 0a는 시연 모드(메모리 저장소)만 있다.
 * Supabase 구현은 실제 DB를 붙이는 증분(S1-3 착수 때 결정)에서 같은 인터페이스로 더한다.
 */
export function getRepository(): Repository {
  if (!isDemoMode()) {
    throw new Error("저장소는 지금 시연 모드(MVP_DEMO_MODE=1)에서만 쓸 수 있습니다.");
  }
  // [MVP 전용 — 0b B-0에서 삭제]
  return createMemoryRepository(loadStoreFile(), { onChange: (store) => persistStoreFile(store) });
}
