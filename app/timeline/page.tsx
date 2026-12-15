// [MVP 전용 — 0b B-0에서 삭제] SCR-06 진료과별 타임라인(F-03, S2-3).
// 필터는 주소의 검색 매개변수(dept·inst·from·to)로 받고, 거르기·묶기는 lib/records/timeline.ts 순수 함수가 한다.
import { setRecordDepartmentAction, switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { TimelineScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";
import { buildTimeline, parseTimelineFilter } from "@/lib/records/timeline";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function TimelinePage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const params = await searchParams;
  const filter = parseTimelineFilter(params);
  const data = await ctx.repo.listTimeline(ctx.selected.profile.id);
  const view = buildTimeline(data, filter);
  const notice = noticeMessage(typeof params.notice === "string" ? params.notice : undefined);
  return (
    <AppShell {...ctx} active="timeline" path="/timeline" switchProfile={switchProfileAction}>
      <TimelineScreen
        selected={ctx.selected}
        filter={filter}
        groups={view.groups}
        departments={view.departments}
        institutions={view.institutions}
        total={view.total}
        notice={notice}
        assign={ctx.selected.can_edit ? setRecordDepartmentAction : undefined}
      />
    </AppShell>
  );
}
