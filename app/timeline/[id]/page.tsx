import { notFound, redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { RecordDetailScreen } from "@/components/demo/screens/records";
import { START_PATH } from "@/lib/auth/routes";
import { readProfileContext } from "@/lib/data/home";
import { readTimelineRecord, TIMELINE_PATH } from "@/lib/data/timeline";
import { reportTimelinePage } from "../actions";

export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  const detail = await readTimelineRecord(ctx.supabase, (await params).id);
  const selected = detail && ctx.profiles.find(p => p.profile.id === detail.record.profile_id);
  if (!detail || !selected) notFound();
  return (
    <AppShell profiles={ctx.profiles} selected={selected} active="timeline"
      path={TIMELINE_PATH} switchProfile={selectHomeProfile} coreOnly>
      <RecordDetailScreen detail={detail} report={reportTimelinePage} />
    </AppShell>
  );
}
