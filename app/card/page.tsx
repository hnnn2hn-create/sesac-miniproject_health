// [MVP 전용 — 0b B-0에서 삭제] SCR-08 요약 카드. 결정적 집계(S3-1, lib/card/aggregate.ts)를 지금 시각 기준으로 보여 준다. PDF·공유는 S3-2.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { SummaryCardScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";

export default async function CardPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  // 서비스에서는 현재 시각을 as_of로 넘긴다(F-04-R1a).
  const asOf = new Date();
  const card = await ctx.repo.getCard(ctx.selected.profile.id, asOf);
  return (
    <AppShell {...ctx} active="home" path="/card" switchProfile={switchProfileAction}>
      <SummaryCardScreen selected={ctx.selected} today={kstDate(asOf)} card={card} />
    </AppShell>
  );
}
