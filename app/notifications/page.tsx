// SCR-21 알림 설정(F-15). 지금 저장소는 시연 모드만 있어 시연 화면으로 연다([MVP 전용 — 0b B-0에서 실제 저장소로]).
// VAPID 공개 키는 서버가 화면으로 넘긴다(NEXT_PUBLIC_ 금지, ACC-4).
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { NotificationsScreen } from "@/components/demo/screens/people";
import { MissingStore } from "@/components/demo/ui";
import { DemoNotifyRun, PushDevice } from "@/components/notify/push-device";
import { noticeMessage } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";
import { vapidConfig } from "@/lib/notify/vapid";
import { runDemoNotifyAction, saveNotificationPrefsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const settings = await ctx.repo.getNotificationSettings();
  const publicKey = vapidConfig()?.publicKey ?? null;
  return (
    <AppShell {...ctx} active={null} path="/notifications" switchProfile={switchProfileAction}>
      <NotificationsScreen
        settings={settings}
        publicKey={publicKey}
        notice={noticeMessage(notice)}
        save={saveNotificationPrefsAction}
        device={<PushDevice publicKey={publicKey} />}
        demoRun={<DemoNotifyRun run={runDemoNotifyAction} />}
      />
    </AppShell>
  );
}
