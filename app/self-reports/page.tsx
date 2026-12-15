// [MVP 전용 — 0b B-0에서 삭제] SCR-13 알레르기·과거력: 적기와 카드 포함 토글은 실제로 된다(메모리 저장소, S3-1).
import { addSelfReportAction, switchProfileAction, toggleSelfReportCardAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { SelfReportsScreen } from "@/components/demo/screens/notes";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SelfReportsPage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const reports = await ctx.repo.listSelfReports(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="home" path="/self-reports" switchProfile={switchProfileAction}>
      <SelfReportsScreen
        selected={ctx.selected}
        reports={reports}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        addReport={addSelfReportAction}
        toggleInCard={toggleSelfReportCardAction}
      />
    </AppShell>
  );
}
