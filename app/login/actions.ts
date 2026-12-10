"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword, readCredentials } from "@/lib/auth/password";
import { HOME_PATH, LOGIN_PATH } from "@/lib/auth/routes";
import { createClient } from "@/lib/supabase/server";

// 오류는 코드만 쿼리로 넘긴다. 입력값(이메일·비밀번호)은 URL·로그에 남기지 않는다.
function fail(code: string): never {
  redirect(`${LOGIN_PATH}?error=${code}`);
}

export async function signIn(formData: FormData) {
  const credentials = readCredentials(formData);
  if (!credentials) fail("invalidInput");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(credentials);
  if (error) fail("signInFailed");

  revalidatePath("/", "layout");
  redirect(HOME_PATH);
}

// 메일 인증 없이 가입한다(enable_confirmations = false, PRD 9장).
export async function signUp(formData: FormData) {
  const credentials = readCredentials(formData);
  if (!credentials) fail("invalidInput");
  const check = checkPassword(credentials.password);
  if (!check.ok) fail(check.code);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp(credentials);
  if (error || !data.session) fail("signUpFailed");

  revalidatePath("/", "layout");
  redirect(HOME_PATH);
}
