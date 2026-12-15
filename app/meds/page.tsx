// [MVP 전용 — 0b B-0에서 삭제] SCR-10 오늘의 복약: 체크·취소·재확인 답하기는 실제로 저장된다(메모리 저장소).
// 화면이 보이는 동안 3초마다 다시 불러와 다른 가족의 체크·취소를 반영한다(NFR-12 폴링 경로, S4-2).
import { answerRecheckAction, cancelDoseAction, checkDoseAction, switchProfileAction, switchUserAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { AutoRefresh } from "@/components/demo/auto-refresh";
import { ActingUserSwitch, MedsScreen } from "@/components/demo/screens/meds";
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
  const now = new Date();
  const today = kstDate(now);
  const id = ctx.selected.profile.id;
  const [doses, medications, members] = await Promise.all([
    ctx.repo.listDosesOn(id, today),
    ctx.repo.listMedications(id),
    ctx.repo.listProfileMembers(id),
  ]);
  const details = await Promise.all(medications.map((m) => ctx.repo.getMedication(m.id)));
  const stages = Object.fromEntries(details.map((d) => [d.medication.id, scheduleStage(d.medication, d.schedules.length, today)]));
  return (
    <AppShell {...ctx} active="meds" path="/meds" switchProfile={switchProfileAction}>
      <AutoRefresh />
      <ActingUserSwitch members={members} userId={ctx.me.id} action={switchUserAction} />
      <MedsScreen
        selected={ctx.selected}
        today={today}
        now={now.toISOString()}
        userId={ctx.me.id}
        doses={doses}
        medications={medications}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        checkDose={checkDoseAction}
        cancelDose={cancelDoseAction}
        answerRecheck={answerRecheckAction}
        stages={stages}
      />
    </AppShell>
  );
}
