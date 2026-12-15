// [MVP 전용 — 0b B-0에서 삭제] SCR-12 증상 메모: 저장은 실제로 된다(메모리 저장소).
import { addSymptomAction, switchProfileAction, toggleSymptomCardAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { SymptomsScreen } from "@/components/demo/screens/notes";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SymptomsPage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const symptoms = await ctx.repo.listSymptoms(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="home" path="/symptoms" switchProfile={switchProfileAction}>
      <SymptomsScreen
        selected={ctx.selected}
        symptoms={symptoms}
        today={kstDate(new Date())}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        addSymptom={addSymptomAction}
        toggleInCard={toggleSymptomCardAction}
      />
    </AppShell>
  );
}
