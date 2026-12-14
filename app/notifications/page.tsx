// [MVP 전용 — 0b B-0에서 삭제] SCR-21 알림 설정(시연 뼈대). 웹 푸시는 S4-5.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { NotificationsScreen } from "@/components/demo/screens/people";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function NotificationsPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active={null} path="/notifications" switchProfile={switchProfileAction}>
      <NotificationsScreen />
    </AppShell>
  );
}
