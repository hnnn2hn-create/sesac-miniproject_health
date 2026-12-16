"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CreateInviteState } from "@/components/demo/invite-create-form";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { CONSENT_VERSIONS } from "@/lib/consent";
import { ko, type NoticeCode } from "@/lib/copy/ko";
import { ACTIVE_PROFILE_COOKIE, readProfileContext } from "@/lib/data/home";
import { INVITE_PATH_PREFIX, isTokenShaped } from "@/lib/share/link";
import { getCurrentClaims } from "@/lib/supabase/server";

const familyPath = "/family";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function finish(notice: NoticeCode, back = familyPath): never {
  revalidatePath(familyPath);
  redirect(back + "?notice=" + notice);
}

function idFrom(form: FormData, field: string) {
  const id = form.get(field);
  return typeof id === "string" && uuid.test(id) ? id : null;
}

function noticeFor(error: { code: string }): NoticeCode {
  if (error.code === "42501") return "forbidden";
  if (error.code === "P0002") return "not_found";
  if (error.code === "23505") return "family_already_processed";
  return "invalid";
}

async function context(form: FormData) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  if (form.get("profileId") !== ctx.selected.profile.id) finish("forbidden");
  return { ...ctx, selected: ctx.selected };
}

function inviteToken(form: FormData) {
  const token = form.get("token");
  if (typeof token !== "string" || !isTokenShaped(token)) finish("not_found");
  return token;
}

export async function createInvitationAction(_prev: CreateInviteState, form: FormData): Promise<CreateInviteState> {
  const ctx = await context(form);
  const preset = form.get("preset");
  if (preset !== "view" && preset !== "view_edit") return { url: null, error: ko.demo.notices.invalid };
  const { data, error } = await ctx.supabase.rpc("create_invitation", { p_profile_id: ctx.selected.profile.id, p_preset: preset });
  const token = data?.[0]?.token;
  if (error || typeof token !== "string" || !isTokenShaped(token)) {
    return { url: null, error: error?.code === "42501" ? ko.demo.family.onlyManager : ko.demo.notices.invalid };
  }
  revalidatePath(familyPath);
  return { url: INVITE_PATH_PREFIX + token, error: null };
}

export async function cancelInvitationAction(form: FormData) {
  const ctx = await context(form);
  const id = idFrom(form, "invitationId");
  if (!id) finish("invalid");
  const { data, error } = await ctx.supabase.from("invitations").delete()
    .eq("id", id).eq("profile_id", ctx.selected.profile.id).eq("kind", "access")
    .is("accepted_at", null).is("rejected_at", null).select("id").maybeSingle();
  finish(error ? noticeFor(error) : data ? "invite_canceled" : "forbidden");
}

async function changeMember(form: FormData, revoke: boolean) {
  const ctx = await context(form);
  const id = idFrom(form, "userId");
  const preset = form.get("preset");
  if (!id || id === ctx.claims.sub || id === ctx.selected.profile.account_user_id ||
      (!revoke && preset !== "view" && preset !== "view_edit")) finish("invalid");
  const update = revoke ? { revoked_at: new Date().toISOString() } : { can_edit: preset === "view_edit" };
  const { data, error } = await ctx.supabase.from("profile_access").update(update)
    .eq("profile_id", ctx.selected.profile.id).eq("user_id", id).eq("is_manager", false)
    .is("revoked_at", null).select("id").maybeSingle();
  finish(error ? noticeFor(error) : data ? (revoke ? "member_revoked" : "preset_changed") : "forbidden");
}

export async function setMemberPresetAction(form: FormData) {
  await changeMember(form, false);
}

export async function revokeMemberAction(form: FormData) {
  await changeMember(form, true);
}

export async function grantSubjectConsentAction(form: FormData) {
  const { supabase, selected, claims } = await context(form);
  if (!selected.is_self) finish("forbidden");
  const types = (["sensitive", "overseas_transfer"] as const).filter(type => form.get(type) === "on");
  if (!types.length) finish("invalid");
  const { data, error } = await supabase.from("consents").select("type")
    .eq("profile_id", selected.profile.id).eq("granted_by_user_id", claims.sub).is("withdrawn_at", null);
  if (error) finish(noticeFor(error));
  const active = new Set((data ?? []).map(row => row.type));
  if (types.includes("overseas_transfer") && !types.includes("sensitive") && !active.has("sensitive")) finish("invalid");
  const rows = types.filter(type => !active.has(type)).map(type => ({
    profile_id: selected.profile.id, granted_by_user_id: claims.sub, type, version: CONSENT_VERSIONS[type],
  }));
  if (rows.length) {
    const inserted = await supabase.from("consents").insert(rows);
    if (inserted.error) finish(noticeFor(inserted.error));
  }
  finish("consent_granted");
}

export async function requestSubjectConsentAction(form: FormData) {
  const { selected, supabase } = await context(form);
  if (selected.is_self || !selected.can_edit) finish("forbidden");
  const { error } = await supabase.from("consent_requests").insert({ profile_id: selected.profile.id, types: ["sensitive"] });
  finish(error ? noticeFor(error) : "consent_requested");
}

export async function resolveConsentRequestAction(form: FormData) {
  const { selected, supabase } = await context(form);
  const id = idFrom(form, "requestId");
  if (!selected.is_self || !id) finish("forbidden");
  const decline = form.get("decline") === "1";
  const { data, error } = await supabase.rpc("resolve_consent_request", {
    p_request_id: id, p_sensitive: !decline && form.get("sensitive") === "on",
    p_overseas: !decline && form.get("overseas_transfer") === "on", p_version: CONSENT_VERSIONS.sensitive,
  });
  finish(error ? noticeFor(error) : data === "granted" ? "consent_granted" : "consent_declined");
}

export async function startForInvitationAction(form: FormData) {
  const token = inviteToken(form);
  const path = INVITE_PATH_PREFIX + token;
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) {
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error || !data.session) redirect(path + "?error=session");
  }
  revalidatePath(path);
  redirect(path);
}

export async function acceptInvitationAction(form: FormData) {
  const token = inviteToken(form);
  const path = INVITE_PATH_PREFIX + token;
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(path);
  const { data: profileId, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error || typeof profileId !== "string") finish(error ? noticeFor(error) : "invalid", path);
  (await cookies()).set(ACTIVE_PROFILE_COOKIE, profileId, {
    path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
  });
  finish("invite_accepted");
}
