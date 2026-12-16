// [MVP 전용 — 0b B-0에서 삭제] SCR-07 기록 상세(시연 뼈대).
import { reportPageIssueAction, switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { RecordDetailScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";

type Props = { params: Promise<{ id: string }> };

export default async function RecordPage({ params }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { id } = await params;
  const detail = await ctx.repo.getRecord(decodeURIComponent(id)).catch((e: unknown) => {
    if (e instanceof DataAccessError) return null;
    throw e;
  });
  return (
    <AppShell {...ctx} active="timeline" path="/timeline" switchProfile={switchProfileAction}>
      <RecordDetailScreen detail={detail} report={reportPageIssueAction} />
    </AppShell>
  );
}
