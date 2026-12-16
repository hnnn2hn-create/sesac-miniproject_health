import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { NotificationsScreen } from "@/components/demo/screens/people";
import { PushDevice } from "@/components/notify/push-device";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { readProfileContext } from "@/lib/data/home";
import { readNotificationSettings } from "@/lib/data/notifications";
import { vapidConfig } from "@/lib/notify/vapid";
import { saveNotificationPrefsAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[] }> }) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const settings = await readNotificationSettings(ctx).catch(() => null);
  const publicKey = vapidConfig()?.publicKey ?? null;
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active={null} path="/notifications" switchProfile={selectHomeProfile} coreOnly>
      {settings ? (
        <NotificationsScreen
          settings={settings}
          publicKey={publicKey}
          notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
          save={saveNotificationPrefsAction}
          device={<PushDevice publicKey={publicKey} />}
        />
      ) : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
