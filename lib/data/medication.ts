import "server-only";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, Medication, MedicationDetail, MedicationDose, MedicationLog, MedicationSchedule } from "@/lib/data/types";
import { addDays, kstTimestamp } from "@/lib/date/kst";
import { scheduleStage } from "@/lib/meds/doses";
import type { getCurrentClaims } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof getCurrentClaims>>["supabase"];
type DatabaseLog = Omit<MedicationLog, "checked_by"> & { checked_by: string | null };
type DoseRow = MedicationDose & { medication_logs: DatabaseLog[] };

const logColumns = "id,profile_id,medication_id,dose_id,taken_at,checked_by,canceled_at";

function mapLog(log: DatabaseLog, profiles: AccessibleProfile[]) {
  return {
    ...log,
    checked_by: log.checked_by ?? "",
    checked_by_name: profiles.find(p => log.checked_by && p.profile.account_user_id === log.checked_by)?.profile.display_name ?? ko.home.familyChecker,
  };
}

export async function readMedicationDay(client: Client, profileId: string, date: string, profiles: AccessibleProfile[]) {
  const [meds, scheduled] = await Promise.all([
    client.from("medications").select("*,medication_schedules(id)").eq("profile_id", profileId).order("drug_name_raw"),
    client.from("medication_doses")
      .select("*,medications!inner(profile_id),medication_logs(" + logColumns + ")")
      .eq("medications.profile_id", profileId).is("medication_logs.canceled_at", null)
      .gte("scheduled_at", kstTimestamp(date, "00:00"))
      .lt("scheduled_at", kstTimestamp(addDays(date, 1), "00:00"))
      .order("scheduled_at"),
  ]);
  if (meds.error || !meds.data || scheduled.error || !scheduled.data) throw new Error("medication_day_unavailable");
  const rows = meds.data as unknown as (Medication & { medication_schedules: { id: string }[] })[];
  const stages: Record<string, ReturnType<typeof scheduleStage>> = {};
  const medications: Medication[] = rows.map(({ medication_schedules, ...medication }) => {
    stages[medication.id] = scheduleStage(medication, medication_schedules.length, date);
    return medication;
  });
  const byId = new Map(medications.map(m => [m.id, m]));
  const doses: DoseWithLog[] = [];
  for (const row of scheduled.data as unknown as DoseRow[]) {
    const medication = byId.get(row.medication_id);
    if (!medication) continue;
    const log = row.medication_logs[0];
    doses.push({
      dose: { id: row.id, medication_id: row.medication_id, schedule_id: row.schedule_id, scheduled_at: row.scheduled_at },
      medication, log: log ? mapLog(log, profiles) : null,
    });
  }
  return { medications, doses, stages };
}

export async function readMedicationDetail(client: Client, id: string, profiles: AccessibleProfile[]) {
  const { data, error } = await client.from("medications").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const medication = data as Medication;
  const selected = profiles.find(p => p.profile.id === medication.profile_id);
  if (!selected) return null;
  const [schedules, logs] = await Promise.all([
    client.from("medication_schedules").select("id,medication_id,time_of_day,activated_at")
      .eq("medication_id", id).not("activated_at", "is", null).order("time_of_day"),
    client.from("medication_logs").select(logColumns)
      .eq("medication_id", id).is("dose_id", null).is("canceled_at", null).order("taken_at", { ascending: false }).limit(5),
  ]);
  if (schedules.error || logs.error) throw new Error("medication_detail_unavailable");
  const detail: MedicationDetail = {
    medication, can_edit: selected.can_edit,
    schedules: ((schedules.data ?? []) as MedicationSchedule[]).map(s => ({ ...s, time_of_day: s.time_of_day.slice(0, 5) })),
    prn_logs: ((logs.data ?? []) as DatabaseLog[]).map(log => mapLog(log, profiles)),
  };
  return { detail, selected };
}
