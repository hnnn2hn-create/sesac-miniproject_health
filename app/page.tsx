import { redirect } from "next/navigation";
import { GUIDE_PATH, HOME_PATH } from "@/lib/auth/routes";
import { hasSupabaseEnv } from "@/lib/supabase/env";

export default function Index() {
  redirect(process.env.PRESENTATION_HOME === "1" || !hasSupabaseEnv() ? GUIDE_PATH : HOME_PATH);
}
