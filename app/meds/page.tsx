// [MVP 전용 — 0b B-0에서 삭제] SCR-10 오늘의 복약: 체크·취소는 실제로 저장된다(메모리 저장소).
import { cancelDoseAction, checkDoseAction, switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { MedsScreen } from "@/components/demo/screens/meds";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";
import { scheduleStage } from "@/lib/meds/doses";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function MedsPage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const today = kstDate(new Date());
  const id = ctx.selected.profile.id;
  const [doses, medications] = await Promise.all([ctx.repo.listDosesOn(id, today), ctx.repo.listMedications(id)]);
  const details = await Promise.all(medications.map((m) => ctx.repo.getMedication(m.id)));
  const stages = Object.fromEntries(details.map((d) => [d.medication.id, scheduleStage(d.medication, d.schedules.length, today)]));
  return (
    <AppShell {...ctx} active="meds" path="/meds" switchProfile={switchProfileAction}>
      <MedsScreen
        selected={ctx.selected}
        today={today}
        doses={doses}
        medications={medications}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        checkDose={checkDoseAction}
        cancelDose={cancelDoseAction}
        stages={stages}
      />
    </AppShell>
  );
}
