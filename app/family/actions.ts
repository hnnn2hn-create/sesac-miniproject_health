"use server";
// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한, SCR-18 초대 수락·동의 요청 처리 동작(S4-4).
// 권한은 저장소(create/accept_invitation, profile_access 정책, TR-1·TR-2, resolve_consent_request와 같은 규칙)가 다시 검사한다.
// 초대 토큰 원문은 만든 응답에만 담고 로그·쿠키·저장소에 남기지 않는다(DB에는 해시만, F-07-R1).
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CreateInviteState } from "@/components/demo/invite-create-form";
import { ko, type NoticeCode } from "@/lib/copy/ko";
import { DataAccessError, getRepository } from "@/lib/data";
import type { AccessPreset, SubjectConsent } from "@/lib/data/types";
import { PROFILE_COOKIE, USER_COOKIE, loadDemo, requireDemo } from "@/lib/demo/session";
import { INVITE_PATH_PREFIX, isTokenShaped } from "@/lib/share/link";

async function context() {
  const ctx = await loadDemo();
  if (!ctx) redirect("/home");
  return ctx;
}

async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

const presetOf = (formData: FormData): AccessPreset => (formData.get("preset") === "view_edit" ? "view_edit" : "view");

const consentOf = (formData: FormData): SubjectConsent => ({
  sensitive: formData.get("sensitive") === "on",
  overseas_transfer: formData.get("overseas_transfer") === "on",
});

/** 실행하고 /family로 알림과 함께 돌아간다. 저장소 오류는 알림 코드로 바꾼다. */
async function run(done: NoticeCode, work: () => Promise<NoticeCode | void>, back = "/family"): Promise<never> {
  let notice: NoticeCode = done;
  try {
    notice = (await work()) ?? done;
  } catch (e) {
    if (!(e instanceof DataAccessError)) throw e;
    notice = e.code;
  }
  revalidatePath("/", "layout");
  redirect(`${back}?notice=${notice}`);
}

export async function createInvitationAction(_prev: CreateInviteState, formData: FormData): Promise<CreateInviteState> {
  const ctx = await context();
  try {
    const { token } = await ctx.repo.createInvitation(ctx.selected.profile.id, presetOf(formData));
    revalidatePath("/family");
    return { url: `${await origin()}${INVITE_PATH_PREFIX}${token}`, error: null };
  } catch (e) {
    if (e instanceof DataAccessError) return { url: null, error: e.code === "forbidden" ? ko.demo.family.onlyManager : ko.demo.notices[e.code] };
    throw e;
  }
}

export async function cancelInvitationAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await run("invite_canceled", () => ctx.repo.cancelInvitation(String(formData.get("invitationId") ?? "")));
}

export async function setMemberPresetAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await run("preset_changed", () =>
    ctx.repo.setMemberPreset(ctx.selected.profile.id, String(formData.get("userId") ?? ""), presetOf(formData)),
  );
}

export async function revokeMemberAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await run("member_revoked", () => ctx.repo.revokeMember(ctx.selected.profile.id, String(formData.get("userId") ?? "")));
}

/** 정보주체 본인 동의(F-07-R9). 본인 프로필에만. */
export async function grantSubjectConsentAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await run("consent_granted", () => ctx.repo.grantSubjectConsent(ctx.selected.profile.id, consentOf(formData)));
}

export async function requestSubjectConsentAction(): Promise<void> {
  const ctx = await context();
  await run("consent_requested", () => ctx.repo.requestSubjectConsent(ctx.selected.profile.id));
}

/** 동의 요청 처리(AC-F07-15). "거절" 버튼은 decline=1로 두 항목 모두 false. */
export async function resolveConsentRequestAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const decline = formData.get("decline") === "1";
  await run("consent_granted", async () => {
    const input = decline ? { sensitive: false, overseas_transfer: false } : consentOf(formData);
    const result = await ctx.repo.resolveConsentRequest(String(formData.get("requestId") ?? ""), input);
    return result === "granted" ? "consent_granted" : "consent_declined";
  });
}

/** SCR-18 초대 수락. 성공하면 그 프로필을 골라 /family로 간다. 실패하면 같은 초대 화면에 알린다. */
export async function acceptInvitationAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const token = String(formData.get("token") ?? "");
  if (!isTokenShaped(token)) redirect("/family?notice=not_found");
  let profileId: string | null = null;
  let notice: NoticeCode = "invite_accepted";
  try {
    profileId = await ctx.repo.acceptInvitation(token);
  } catch (e) {
    if (!(e instanceof DataAccessError)) throw e;
    notice = e.code;
  }
  revalidatePath("/", "layout");
  if (!profileId) redirect(`${INVITE_PATH_PREFIX}${token}?notice=${notice}`);
  (await cookies()).set(PROFILE_COOKIE, profileId, { path: "/", httpOnly: true, sameSite: "lax" });
  redirect(`/family?notice=${notice}`);
}

/**
 * [MVP 전용] 초대 화면의 "지금 사용하는 사람(시연)" 바꾸기. 초대받는 사람은 아직 권한이 없으므로
 * 시연 데이터의 모든 사람 중에서 고른다(로그인 아님). 모르는 사용자 ID는 무시한다.
 */
export async function switchInviteUserAction(formData: FormData): Promise<void> {
  requireDemo();
  const id = formData.get("userId");
  const token = String(formData.get("token") ?? "");
  if (typeof id === "string") {
    const user = await getRepository(id).getCurrentUser();
    if (user.id === id) (await cookies()).set(USER_COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax" });
  }
  revalidatePath("/", "layout");
  redirect(isTokenShaped(token) ? `${INVITE_PATH_PREFIX}${token}` : "/family");
}
