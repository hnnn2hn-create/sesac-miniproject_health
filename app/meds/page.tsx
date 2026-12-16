// 화면이 보이는 동안 3초마다 다시 불러와 다른 가족의 체크·취소를 반영한다(NFR-12 폴링 경로, S4-2).
import { redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { answerRecheckAction, cancelDoseAction, checkDoseAction } from "./actions";
import { AppShell } from "@/components/demo/app-shell";
import { AutoRefresh } from "@/components/demo/auto-refresh";
import { MedsScreen } from "@/components/demo/screens/meds";
import { FormMessage } from "@/app/form-message";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { readProfileContext } from "@/lib/data/home";
import { readMedicationDay } from "@/lib/data/medication";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function MedsPage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const now = new Date();
  const today = kstDate(now);
  const data = await readMedicationDay(ctx.supabase, ctx.selected.profile.id, today, ctx.profiles).catch(() => null);
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="meds" path="/meds" switchProfile={selectHomeProfile} coreOnly>
      <AutoRefresh />
      {data ? <MedsScreen
        selected={ctx.selected}
        today={today}
        now={now.toISOString()}
        userId={ctx.claims.sub}
        {...data}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        checkDose={checkDoseAction}
        cancelDose={cancelDoseAction}
        answerRecheck={answerRecheckAction}
      /> : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
