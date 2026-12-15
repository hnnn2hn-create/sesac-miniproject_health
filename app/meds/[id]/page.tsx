// [MVP 전용 — 0b B-0에서 삭제] SCR-11 복약 일정: 일정 미리보기·확인·시각 바꾸기·PRN 수동 기록(S4-1, F-05-R1~R3)·복용 그만두기(S4-2).
import { logPrnDoseAction, setMedicationScheduleAction, stopMedicationAction, switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { MedScheduleScreen } from "@/components/demo/screens/meds";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";
import { planDoses, scheduleStage } from "@/lib/meds/doses";
import { parseRegimen } from "@/lib/meds/regimen";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string | string[] }> };

export default async function MedSchedulePage({ params, searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { id } = await params;
  const { notice } = await searchParams;
  const detail = await ctx.repo.getMedication(decodeURIComponent(id)).catch((e: unknown) => {
    if (e instanceof DataAccessError) return null;
    throw e;
  });
  const now = new Date();
  const preview = detail ? parseRegimen(detail.medication) : null;
  const stage = detail ? scheduleStage(detail.medication, detail.schedules.length, kstDate(now)) : null;
  const planned =
    detail && preview?.kind === "scheduled"
      ? planDoses({ course_start: detail.medication.course_start, expected_end_date: detail.medication.expected_end_date, times: preview.times }, now)
      : [];
  return (
    <AppShell {...ctx} active="meds" path="/meds" switchProfile={switchProfileAction}>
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
