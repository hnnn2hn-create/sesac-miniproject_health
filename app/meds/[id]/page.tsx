import { notFound, redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { logPrnDoseAction, setMedicationScheduleAction, stopMedicationAction } from "../actions";
import { AppShell } from "@/components/demo/app-shell";
import { MedScheduleScreen } from "@/components/demo/screens/meds";
import { START_PATH } from "@/lib/auth/routes";
import { readProfileContext } from "@/lib/data/home";
import { readMedicationDetail } from "@/lib/data/medication";
import { noticeMessage } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";
import { planDoses, scheduleStage } from "@/lib/meds/doses";
import { parseRegimen } from "@/lib/meds/regimen";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string | string[] }> };

export default async function MedSchedulePage({ params, searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  const { id } = await params;
  const { notice } = await searchParams;
  const result = await readMedicationDetail(ctx.supabase, id, ctx.profiles);
  if (!result) notFound();
  const { detail, selected } = result;
  const now = new Date();
  const preview = detail ? parseRegimen(detail.medication) : null;
  const stage = detail ? scheduleStage(detail.medication, detail.schedules.length, kstDate(now)) : null;
  const planned =
    detail && preview?.kind === "scheduled"
      ? planDoses({ course_start: detail.medication.course_start, expected_end_date: detail.medication.expected_end_date, times: preview.times }, now)
      : [];
  return (
    <AppShell profiles={ctx.profiles} selected={selected} active="meds" path="/meds" switchProfile={selectHomeProfile} coreOnly>
      <MedScheduleScreen
        detail={detail}
        preview={preview}
        stage={stage}
        planned={planned}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        setSchedule={setMedicationScheduleAction}
        logPrn={logPrnDoseAction}
        stop={stopMedicationAction}
      />
    </AppShell>
  );
}
