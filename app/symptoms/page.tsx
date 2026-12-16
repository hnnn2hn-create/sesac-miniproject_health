import { redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { addSymptomAction, toggleSymptomCardAction } from "./actions";
import { AppShell } from "@/components/demo/app-shell";
import { SymptomsScreen } from "@/components/demo/screens/notes";
import { FormMessage } from "@/app/form-message";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { readProfileContext } from "@/lib/data/home";
import type { Symptom } from "@/lib/data/types";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SymptomsPage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const { data, error } = await ctx.supabase.from("symptoms").select("*")
    .eq("profile_id", ctx.selected.profile.id).order("started_on", { ascending: false });
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="home" path="/symptoms" switchProfile={selectHomeProfile} coreOnly>
      {error ? <FormMessage error={ko.home.loadFailed} /> : <SymptomsScreen
        selected={ctx.selected}
        symptoms={(data ?? []) as Symptom[]}
        today={kstDate(new Date())}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        addSymptom={addSymptomAction}
        toggleInCard={toggleSymptomCardAction}
      />}
    </AppShell>
  );
}
