"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CONSENT_PATH, HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ACTIVE_PROFILE_COOKIE, readAccessibleProfiles } from "@/lib/data/home";
import { isValidDate, kstDate } from "@/lib/date/kst";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function selectHomeProfile(form: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  const id = form.get("profileId");
  if (typeof id !== "string") redirect(HOME_PATH);
  const profiles = await readAccessibleProfiles(supabase, claims.sub).catch(() => []);
  if (!profiles.some(profile => profile.profile.id === id)) redirect(HOME_PATH);

  (await cookies()).set(ACTIVE_PROFILE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  const back = form.get("back");
  redirect(back === "/meds" || back === "/timeline" || back === "/card" || back === "/card/share" || back === "/symptoms" || back === "/self-reports" || back === "/family" || back === "/notifications" ? back : HOME_PATH);
}

export async function createHomeProfile(form: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);

  const rawName = form.get("displayName");
  const name = typeof rawName === "string" ? rawName.trim() : "";
  const date = form.get("birthDate");
  if (!name || name.length > 80 || typeof date !== "string" || !isValidDate(date) || date > kstDate(new Date())) {
    redirect(HOME_PATH + "?error=invalidProfile");
  }
  const { error } = await supabase.rpc("create_own_profile", { display_name: name, birth_date: date });
  if (error) redirect(HOME_PATH + "?error=saveProfile");
  redirect(CONSENT_PATH);
}
