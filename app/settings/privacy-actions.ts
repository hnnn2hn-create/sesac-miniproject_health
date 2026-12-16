"use server";
// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 SCR-19 동작(S5-2): 동의 철회·다시 동의, 프로필·계정 삭제 요청, 시연 사용자 바꾸기.
// 권한 검사는 저장소가 다시 한다(DB: consents 정책·request_deletion). 계정 삭제 뒤에는 loadDemo를 쓸 수 없어 저장소를 직접 연다.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DataAccessError, getDemoStoreAccess, getRepository } from "@/lib/data";
import type { NoticeCode } from "@/lib/copy/ko";
import { isMvpConsentType } from "@/lib/consent";
import { PROFILE_COOKIE, USER_COOKIE, requireDemo } from "@/lib/demo/session";
import { runDemoWorker } from "@/lib/demo/worker";

const CONSENTS_PATH = "/settings/consents";
const DELETION_PATH = "/settings/deletion";

async function demoRepo() {
  requireDemo();
  return getRepository((await cookies()).get(USER_COOKIE)?.value);
}

async function attempt(work: () => Promise<unknown>, ok: NoticeCode): Promise<NoticeCode> {
  try {
    await work();
    return ok;
  } catch (e) {
    if (e instanceof DataAccessError) return e.code;
    throw e;
  }
}

function done(path: string, notice: NoticeCode): never {
  revalidatePath("/", "layout");
  redirect(`${path}?notice=${notice}`);
}

export async function withdrawConsentAction(formData: FormData): Promise<void> {
  const repo = await demoRepo();
  const type = formData.get("type");
  if (!isMvpConsentType(type) || type === "terms") done(CONSENTS_PATH, "invalid");
  done(CONSENTS_PATH, await attempt(() => repo.withdrawConsent(type), "consent_withdrawn"));
}

export async function regrantConsentAction(formData: FormData): Promise<void> {
  const repo = await demoRepo();
  const type = formData.get("type");
  if (type !== "sensitive" && type !== "overseas_transfer") done(CONSENTS_PATH, "invalid");
  const own = (await repo.listProfiles()).find((p) => p.is_self);
  if (!own) done(CONSENTS_PATH, "not_found");
  const notice = await attempt(
    () => repo.grantSubjectConsent(own.profile.id, { sensitive: type === "sensitive", overseas_transfer: type === "overseas_transfer" }),
    "consent_granted",
  );
  done(CONSENTS_PATH, notice);
}

export async function requestProfileDeletionAction(formData: FormData): Promise<void> {
  const repo = await demoRepo();
  if (formData.get("confirm") !== "on") done(DELETION_PATH, "invalid");
  const profileId = String(formData.get("profileId") ?? "");
  done(DELETION_PATH, await attempt(() => repo.requestDeletion("profile", profileId), "deletion_profile"));
}

export async function requestAccountDeletionAction(formData: FormData): Promise<void> {
  const repo = await demoRepo();
  if (formData.get("confirm") !== "on") done(DELETION_PATH, "invalid");
  const notice = await attempt(() => repo.requestDeletion("account"), "deletion_account");
  // 실제는 jobs insert 트리거가 워커를 부른다. 시연은 같은 서버에서 바로 돌려 ban_user를 처리한다(S1-4와 같은 방식).
  if (notice === "deletion_account") await runDemoWorker().catch(() => undefined);
  (await cookies()).delete(PROFILE_COOKIE);
  done(DELETION_PATH, notice);
}

/** 계정 삭제로 차단된 시연 사용자 대신 다른 사람으로 시연을 이어 간다(로그인 아님). 차단된 사용자는 고를 수 없다. */
export async function switchDemoUserAction(formData: FormData): Promise<void> {
  requireDemo();
  const id = formData.get("userId");
  const user = getDemoStoreAccess().load().users.find((u) => u.id === id && !u.banned_at);
  if (user) {
    const jar = await cookies();
    jar.set(USER_COOKIE, user.id, { path: "/", httpOnly: true, sameSite: "lax" });
    jar.delete(PROFILE_COOKIE);
  }
  revalidatePath("/", "layout");
  redirect("/home");
}
