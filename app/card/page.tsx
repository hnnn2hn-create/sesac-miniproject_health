// [MVP 전용 — 0b B-0에서 삭제] SCR-08 요약 카드(시연 뼈대). 결정적 집계·PDF는 S3-1·S3-2.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { SummaryCardScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";

export default async function CardPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const id = ctx.selected.profile.id;
  const [medications, records, selfReports, symptoms] = await Promise.all([
    ctx.repo.listMedications(id),
    ctx.repo.listRecords(id),
    ctx.repo.listSelfReports(id),
    ctx.repo.listSymptoms(id),
  ]);
  return (
    <AppShell {...ctx} active="home" path="/card" switchProfile={switchProfileAction}>
      <SummaryCardScreen
        selected={ctx.selected}
        today={kstDate(new Date())}
        medications={medications}
        records={records}
        selfReports={selfReports}
        symptoms={symptoms}
      />
    </AppShell>
  );
}
