import { redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { addSelfReportAction, toggleSelfReportCardAction } from "../symptoms/actions";
import { AppShell } from "@/components/demo/app-shell";
import { SelfReportsScreen } from "@/components/demo/screens/notes";
import { FormMessage } from "@/app/form-message";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { readProfileContext } from "@/lib/data/home";
import type { SelfReport } from "@/lib/data/types";
import { ko, noticeMessage } from "@/lib/copy/ko";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SelfReportsPage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const { data, error } = await ctx.supabase.from("self_reports").select("*")
    .eq("profile_id", ctx.selected.profile.id).order("reported_at", { ascending: false });
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="home" path="/self-reports" switchProfile={selectHomeProfile} coreOnly>
      {error ? <FormMessage error={ko.home.loadFailed} /> : <SelfReportsScreen
        selected={ctx.selected}
        reports={(data ?? []) as SelfReport[]}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        addReport={addSelfReportAction}
        toggleInCard={toggleSelfReportCardAction}
      />}
    </AppShell>
  );
}
