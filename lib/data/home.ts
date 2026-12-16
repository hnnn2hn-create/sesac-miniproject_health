import "server-only";
import type { AccessibleProfile, HealthDocument, Profile } from "@/lib/data/types";
import { addDays, kstTimestamp } from "@/lib/date/kst";
import { ko } from "@/lib/copy/ko";
import { cookies } from "next/headers";
import { getCurrentClaims, type createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;
type AccessRow = { can_edit: boolean; profiles: Profile };
type DoseRow = {
  id: string;
  scheduled_at: string;
  medications: { drug_name_raw: string };
  medication_logs: { checked_by: string | null; taken_at: string }[];
};

export const ACTIVE_PROFILE_COOKIE = "health_active_profile";

export async function readAccessibleProfiles(client: Client, userId: string): Promise<AccessibleProfile[]> {
  const { data, error } = await client.from("profile_access")
    .select("can_edit, profiles!inner(id, account_user_id, display_name, birth_date)")
    .eq("user_id", userId).eq("can_view", true).is("revoked_at", null);
  if (error || !data) throw new Error("home_profiles_unavailable");
  return (data as unknown as AccessRow[]).map(({ can_edit, profiles }) => ({
    profile: profiles,
    is_self: profiles.account_user_id === userId,
    can_edit,
    relation_label: null,
  })).sort((a, b) => Number(b.is_self) - Number(a.is_self) || a.profile.display_name.localeCompare(b.profile.display_name, "ko"));
}

export async function readHomeRecords(client: Client, selected: AccessibleProfile, profiles: AccessibleProfile[], date: string) {
  const id = selected.profile.id;
  const [documents, doses] = await Promise.all([
    client.from("documents")
      .select("id, document_type, status")
      .eq("profile_id", id)
      .or("status.in.(verifying,extracting,needs_review,manual),and(status.eq.failed,failure_code.eq.extract_failed)")
      .order("created_at", { ascending: false }),
    client.from("medication_doses")
      .select("id, scheduled_at, medications!inner(drug_name_raw), medication_logs(checked_by, taken_at)")
      .eq("medications.profile_id", id)
      .is("medication_logs.canceled_at", null)
      .gte("scheduled_at", kstTimestamp(date, "00:00"))
      .lt("scheduled_at", kstTimestamp(addDays(date, 1), "00:00"))
      .order("scheduled_at"),
  ]);
  if (documents.error || doses.error || !documents.data || !doses.data) throw new Error("home_records_unavailable");

  return {
    pendingDocs: documents.data as Pick<HealthDocument, "id" | "document_type" | "status">[],
    doses: (doses.data as unknown as DoseRow[]).map(row => {
      const log = row.medication_logs[0];
      return {
        dose: { id: row.id, scheduled_at: row.scheduled_at },
        medication: row.medications,
        log: log ? {
          taken_at: log.taken_at,
          checked_by_name: profiles.find(p => log.checked_by && p.profile.account_user_id === log.checked_by)?.profile.display_name
            ?? ko.home.familyChecker,
        } : null,
      };
    }),
  };
}

export async function readProfileContext() {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return null;
  const [profiles, jar] = await Promise.all([readAccessibleProfiles(supabase, claims.sub), cookies()]);
  const chosen = jar.get(ACTIVE_PROFILE_COOKIE)?.value;
  return { supabase, claims, profiles, selected: profiles.find(p => p.profile.id === chosen) ?? profiles[0] };
}
