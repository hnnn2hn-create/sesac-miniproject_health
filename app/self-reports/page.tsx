// [MVP 전용 — 0b B-0에서 삭제] SCR-13 알레르기·과거력(시연 뼈대). 입력은 S3-1.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { SelfReportsScreen } from "@/components/demo/screens/notes";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function SelfReportsPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const reports = await ctx.repo.listSelfReports(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="home" path="/self-reports" switchProfile={switchProfileAction}>
      <SelfReportsScreen selected={ctx.selected} reports={reports} />
    </AppShell>
  );
}
