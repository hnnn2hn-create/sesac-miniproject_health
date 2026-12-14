// [MVP 전용 — 0b B-0에서 삭제] SCR-11 복약 일정(시연 뼈대). 일정 미리보기·시각 조정은 S4-1.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { MedScheduleScreen } from "@/components/demo/screens/meds";
import { MissingStore } from "@/components/demo/ui";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";

type Props = { params: Promise<{ id: string }> };

export default async function MedSchedulePage({ params }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { id } = await params;
  const detail = await ctx.repo.getMedication(decodeURIComponent(id)).catch((e: unknown) => {
    if (e instanceof DataAccessError) return null;
    throw e;
  });
  return (
    <AppShell {...ctx} active="meds" path="/meds" switchProfile={switchProfileAction}>
      <MedScheduleScreen detail={detail} />
    </AppShell>
  );
}
