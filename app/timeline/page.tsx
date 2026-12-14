// [MVP 전용 — 0b B-0에서 삭제] SCR-06 타임라인(시연 뼈대).
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { TimelineScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

type Props = { searchParams: Promise<{ dept?: string | string[] }> };

export default async function TimelinePage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { dept } = await searchParams;
  const records = await ctx.repo.listRecords(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="timeline" path="/timeline" switchProfile={switchProfileAction}>
      <TimelineScreen selected={ctx.selected} records={records} dept={typeof dept === "string" ? dept : null} />
    </AppShell>
  );
}
