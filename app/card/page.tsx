import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { SummaryCardScreen } from "@/components/demo/screens/records";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { readCard } from "@/lib/data/card";
import { readProfileContext } from "@/lib/data/home";
import { kstDate } from "@/lib/date/kst";

export default async function CardPage() {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  // 서비스에서는 현재 시각을 as_of로 넘긴다(F-04-R1a).
  const asOf = new Date();
  const card = await readCard(ctx.supabase, ctx.selected.profile.id, asOf);
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="home" path="/card" switchProfile={selectHomeProfile} coreOnly>
      {card ? <SummaryCardScreen selected={ctx.selected} today={kstDate(asOf)} card={card} pdfHref={`/card/pdf?profile=${encodeURIComponent(ctx.selected.profile.id)}`} /> : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
