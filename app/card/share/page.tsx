// [MVP 전용 — 0b B-0에서 삭제] SCR-09 공유 관리(시연 뼈대). 링크 발급·폐기는 S3-2.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ShareScreen } from "@/components/demo/screens/records";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function SharePage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active="home" path="/card/share" switchProfile={switchProfileAction}>
      <ShareScreen selected={ctx.selected} />
    </AppShell>
  );
}
