"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function startWithoutAccount() {
  if (!hasSupabaseEnv()) redirect(START_PATH);
  const { supabase, claims } = await getCurrentClaims();
  if (claims) redirect(HOME_PATH);

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.session) redirect(START_PATH + "?error=session");
  revalidatePath("/", "layout");
  redirect(HOME_PATH);
}
