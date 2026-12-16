// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 화면 공통: 현재 사용자, 볼 수 있는 프로필, 선택한 프로필(쿠키로 유지).
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { HOME_PATH } from "@/lib/auth/routes";
import { getDemoStoreAccess, getRepository, type Repository } from "@/lib/data";
import type { AccessibleProfile, UserAccount } from "@/lib/data/types";
import { isDemoMode } from "./mode";
import { DemoStoreMissingError } from "./store-file";

/** 선택한 프로필을 기억하는 쿠키(탭을 옮겨도 유지). 값은 프로필 ID뿐이다. */
export const PROFILE_COOKIE = "mvp_demo_profile";
/** 시연에서 지금 사용하는 사람(두 가족 계정의 동기화를 브라우저 두 개로 보려고). 값은 사용자 ID뿐, 로그인 아님. */
export const USER_COOKIE = "mvp_demo_user";
const DELETION_STATUS_PATH = "/settings/deletion";

export type DemoContext = {
  repo: Repository;
  me: UserAccount;
  profiles: AccessibleProfile[];
  selected: AccessibleProfile;
};

/** 시연 데이터의 모든 사람(초대 화면에서 아직 권한이 없는 사람으로 바꿔 수락해 보려고). */
export function listDemoUsers(): UserAccount[] {
  return getDemoStoreAccess().load().users;
}

/** 시연 모드가 아니면 /home으로 보낸다(새 화면은 지금 시연 모드에서만 동작). */
export function requireDemo(): void {
  if (!isDemoMode()) redirect(HOME_PATH);
}

/**
 * 화면에 필요한 공통 값. 시연 데이터가 없으면 null(화면은 "npm run seed" 안내를 보인다).
 * 쿠키의 프로필을 지금 사용자가 볼 수 없으면(seed를 바꾼 경우) 본인 프로필로 돌아간다.
 */
export const loadDemo = cache(async (): Promise<DemoContext | null> => {
  requireDemo();
  let repo: Repository;
  try {
    const jar = await cookies();
    repo = getRepository(jar.get(USER_COOKIE)?.value);
    const me = await repo.getCurrentUser();
    const profiles = await repo.listProfiles();
    // 계정 삭제를 요청해 차단되었거나 볼 수 있는 프로필이 없으면 삭제 진행 상태 화면으로(S5-2, 그 화면은 loadDemo를 쓰지 않는다)
    if (me.banned_at || profiles.length === 0) redirect(DELETION_STATUS_PATH);
    const wanted = jar.get(PROFILE_COOKIE)?.value;
    const selected = profiles.find((p) => p.profile.id === wanted) ?? profiles[0];
    return { repo, me, profiles, selected };
  } catch (e) {
    if (e instanceof DemoStoreMissingError) return null;
    throw e;
  }
});
