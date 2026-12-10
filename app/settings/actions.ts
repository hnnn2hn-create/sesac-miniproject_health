"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword } from "@/lib/auth/password";
import { LOGIN_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function changePassword(formData: FormData) {
  // Server Action 안에서도 인가를 다시 검사한다(NFR-04).
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(`${LOGIN_PATH}?error=unauthorized`);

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

export async function signOut() {
  const { supabase } = await getCurrentClaims();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect(LOGIN_PATH);
}
