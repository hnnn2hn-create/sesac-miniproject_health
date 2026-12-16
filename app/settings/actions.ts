"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword } from "@/lib/auth/password";
import { START_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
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

// 계정 삭제 요청(F-11-R3, 8.4 request_deletion). 접수·권한 회수·링크 폐기·ban_user 작업 등록은 DB 함수가 한 트랜잭션으로 한다.
// 로그인 차단은 워커가 끝낸 뒤 적용되므로 지금 세션은 여기서 끝낸다(남은 access token도 RLS로 0행, AC-F11-3).
export async function requestAccountDeletion(formData: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(`${START_PATH}?error=unauthorized`);
  if (formData.get("confirm") !== "on") redirect(`${SETTINGS_PATH}?error=deletionConfirm`);

  const { error } = await supabase.rpc("request_deletion", { p_scope: "account" });
  if (error) redirect(`${SETTINGS_PATH}?error=deletionFailed`);

  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(START_PATH);
}

export async function signOut() {
  const { supabase } = await getCurrentClaims();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(START_PATH);
}
