import "server-only";
import { kstDate } from "@/lib/date/kst";
import { isDemoMode } from "@/lib/demo/mode";
import { buildStore } from "@/lib/demo/seed";
import { createFileObjectStore } from "@/lib/demo/object-store";
import { loadStoreFile, persistStoreFile } from "@/lib/demo/store-file";
import seedJson from "@/seed/demo.json";
import type { DemoStore } from "./types";
import { createMemoryObjectStore, createMemoryRepository } from "./memory";
import type { ObjectStore, Repository } from "./repository";

export { DataAccessError, type Repository } from "./repository";

// [MVP 전용 — 0b B-0에서 삭제] Vercel 같은 배포 서버는 파일 저장이 막혀 있고 .data/도 올라가지 않는다.
// 그래서 배포 서버에서는 seed/demo.json으로 메모리에만 저장소를 만든다.
// 화면에서 바꾼 내용은 서버가 다시 시작되면 seed 상태로 돌아간다.
let memoryOnlyStore: DemoStore | null = null;
const memoryOnlyObjects = createMemoryObjectStore();

function loadMemoryOnlyStore(): DemoStore {
  if (!memoryOnlyStore) {
    const result = buildStore(seedJson, kstDate(new Date()));
    if (!result.ok) {
      throw new Error(`seed/demo.json에 고칠 곳이 있습니다: ${result.errors.join(", ")}`);
    }
    memoryOnlyStore = result.store;
  }
  return memoryOnlyStore;
}

/**
 * 화면용 저장소. 0a는 시연 모드(메모리 저장소)만 있다.
 * Supabase 구현은 실제 DB를 붙이는 증분(S1-3 착수 때 결정)에서 같은 인터페이스로 더한다.
 */
export function getRepository(actorUserId?: string): Repository {
  if (!isDemoMode()) {
    throw new Error("저장소는 지금 시연 모드(MVP_DEMO_MODE=1)에서만 쓸 수 있습니다.");
  }
  // [MVP 전용 — 0b B-0에서 삭제] actorUserId: 시연에서 두 가족 계정을 나란히 볼 때 고른 사용자(로그인 아님)
  if (process.env.VERCEL) {
    return createMemoryRepository(loadMemoryOnlyStore(), { objects: memoryOnlyObjects, actorUserId });
  }
  return createMemoryRepository(loadStoreFile(), {
    onChange: (store) => persistStoreFile(store),
    objects: createFileObjectStore(),
    actorUserId,
  });
}

/**
 * [MVP 전용 — 0b B-0에서 삭제] 시연 워커(lib/worker/demo-backend.ts)가 쓰는 저장소 직접 접근.
 * 워커는 사용자 권한이 아니라 서버 권한으로 동작하므로 Repository를 거치지 않는다.
 */
export function getDemoStoreAccess(): {
  load(): DemoStore;
  save(store: DemoStore): void;
  objects: ObjectStore;
} {
  if (!isDemoMode()) throw new Error("시연 워커는 시연 모드(MVP_DEMO_MODE=1)에서만 씁니다.");
  if (process.env.VERCEL) {
    return { load: loadMemoryOnlyStore, save: () => undefined, objects: memoryOnlyObjects };
  }
  return { load: () => loadStoreFile(), save: (store) => persistStoreFile(store), objects: createFileObjectStore() };
}
