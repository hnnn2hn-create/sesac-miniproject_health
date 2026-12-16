"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword } from "@/lib/auth/password";
import { START_PATH, SETTINGS_DELETION_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function changePassword(formData: FormData) {
  // Server Action 안에서도 인가를 다시 검사한다(NFR-04).
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(`${START_PATH}?error=unauthorized`);

  if (claims.is_anonymous === true) redirect(SETTINGS_PATH);

  const password = formData.get("password");
  const confirm = formData.get("confirm");
  if (typeof password !== "string" || typeof confirm !== "string") {
    redirect(`${SETTINGS_PATH}?error=invalidInput`);
  }
  const check = checkPassword(password, confirm);
  if (!check.ok) redirect(`${SETTINGS_PATH}?error=${check.code}`);

  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect(`${SETTINGS_PATH}?error=updateFailed`);

  redirect(`${SETTINGS_PATH}?changed=1`);
}

export async function requestProfileDeletion(formData: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  if (formData.get("confirm") !== "on") redirect(`${SETTINGS_DELETION_PATH}?error=deletionConfirm`);

  const { data: profile, error: profileError } = await supabase.from("profiles").select("id")
    .eq("account_user_id", claims.sub).is("deletion_requested_at", null).maybeSingle();
  if (profileError || !profile || profile.id !== formData.get("profileId")) {
    redirect(`${SETTINGS_DELETION_PATH}?error=profileDeletionFailed`);
  }
  const { error } = await supabase.rpc("request_deletion", { p_scope: "profile", p_profile_id: profile.id });
  if (error) redirect(`${SETTINGS_DELETION_PATH}?error=profileDeletionFailed`);

  revalidatePath("/", "layout");
  redirect(`${SETTINGS_DELETION_PATH}?notice=deletion_profile`);
}

// 접수, 권한 회수, 링크 폐기와 로그인 차단 작업 등록은 DB에서 함께 처리한다.
export async function requestAccountDeletion(formData: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  if (formData.get("confirm") !== "on") redirect(`${SETTINGS_DELETION_PATH}?error=deletionConfirm`);

  const { error } = await supabase.rpc("request_deletion", { p_scope: "account" });
  if (error) redirect(`${SETTINGS_DELETION_PATH}?error=deletionFailed`);

  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(`${START_PATH}?deletion=requested`);
}

export async function signOut() {
  const { supabase } = await getCurrentClaims();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(START_PATH);
}
