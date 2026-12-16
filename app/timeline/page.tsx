import { redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { FormMessage } from "@/app/form-message";
import { AppShell } from "@/components/demo/app-shell";
import { TimelineScreen } from "@/components/demo/screens/records";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { readProfileContext } from "@/lib/data/home";
import { readTimeline, TIMELINE_PATH } from "@/lib/data/timeline";
import { buildTimeline, parseTimelineFilter } from "@/lib/records/timeline";
import { assignTimelineDepartment } from "./actions";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function TimelinePage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const [params, data] = await Promise.all([
    searchParams, readTimeline(ctx.supabase, ctx.selected.profile.id).catch(() => null),
  ]);
  const filter = parseTimelineFilter(params);
  const view = data ? buildTimeline(data, filter) : null;
  const notice = noticeMessage(typeof params.notice === "string" ? params.notice : undefined);
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="timeline"
      path={TIMELINE_PATH} switchProfile={selectHomeProfile} coreOnly>
      {view ? (
        <TimelineScreen selected={ctx.selected} filter={filter} {...view} notice={notice}
          assign={ctx.selected.can_edit ? assignTimelineDepartment : undefined} />
      ) : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
