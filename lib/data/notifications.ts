import "server-only";
import type { readProfileContext } from "@/lib/data/home";
import type { NotificationPref, NotificationSettings } from "@/lib/data/types";
import { DEFAULT_ENABLED, DEFAULT_QUIET } from "@/lib/notify/rules";

type Context = NonNullable<Awaited<ReturnType<typeof readProfileContext>>>;
type PrefRow = Pick<NotificationPref, "profile_id" | "kind" | "enabled" | "quiet_start" | "quiet_end">;

export async function readNotificationSettings({ supabase, claims, profiles }: Context): Promise<NotificationSettings> {
  const [prefs, devices] = await Promise.all([
    supabase.from("notification_prefs").select("profile_id,kind,enabled,quiet_start,quiet_end")
      .eq("recipient_user_id", claims.sub).in("kind", ["dose", "missed_dose"]),
    supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", claims.sub),
  ]);
  if (prefs.error || devices.error) throw new Error("notifications_unavailable");

  const rows = (prefs.data ?? []) as PrefRow[];
  return {
    profiles: profiles.map(profile => {
      const mine = rows.filter(row => row.profile_id === profile.profile.id);
      const dose = mine.find(row => row.kind === "dose");
      const missed = mine.find(row => row.kind === "missed_dose");
      const quiet = missed ?? dose;
      return {
        profile,
        dose: dose?.enabled ?? DEFAULT_ENABLED.dose,
        missed_dose: !profile.is_self && (missed?.enabled ?? DEFAULT_ENABLED.missed_dose),
        quiet_start: quiet?.quiet_start.slice(0, 5) ?? DEFAULT_QUIET.start,
        quiet_end: quiet?.quiet_end.slice(0, 5) ?? DEFAULT_QUIET.end,
        saved: mine.length > 0,
      };
    }),
    subscription_count: devices.count ?? 0,
  };
}
