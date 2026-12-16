// SCR-19 계정·프로필 삭제 요청과 진행 상태(S5-2, F-11-R3·R4). 실제 모드의 계정 삭제 요청은 /settings 화면에 있다(Supabase).
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { DeletionScreen, DeletionStatusList } from "@/components/demo/screens/privacy";
import { MissingStore } from "@/components/demo/ui";
import { Button } from "@/components/ui/button";
import { SETTINGS_PATH } from "@/lib/auth/routes";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { getDemoStoreAccess, getRepository } from "@/lib/data";
import { isDemoMode } from "@/lib/demo/mode";
import { USER_COOKIE } from "@/lib/demo/session";
import { DemoStoreMissingError } from "@/lib/demo/store-file";
import { requestAccountDeletionAction, requestProfileDeletionAction, switchDemoUserAction } from "../privacy-actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SettingsDeletionPage({ searchParams }: Props) {
  if (!isDemoMode()) redirect(SETTINGS_PATH);
  // [MVP 전용 — 0b B-0에서 삭제] 시연 모드. 계정 삭제 뒤에도 진행 상태를 보이도록 loadDemo 대신 저장소를 직접 연다.
  const { notice } = await searchParams;
  const message = noticeMessage(typeof notice === "string" ? notice : undefined);
  let repo;
  try {
    repo = getRepository((await cookies()).get(USER_COOKIE)?.value);
    await repo.getCurrentUser();
  } catch (e) {
    if (e instanceof DemoStoreMissingError) return <MissingStore />;
    throw e;
  }
  const [me, profiles, requests] = await Promise.all([repo.getCurrentUser(), repo.listProfiles(), repo.listDeletionRequests()]);

  if (me.banned_at || profiles.length === 0) {
    const others = getDemoStoreAccess()
      .load()
      .users.filter((u) => u.id !== me.id && !u.banned_at);
    const t = ko.demo.privacy;
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-5 px-5 py-10">
        <p className="rounded bg-secondary px-2 text-secondary-foreground">{ko.demo.banner}</p>
        <h1 className="text-2xl font-bold">{t.deletionTitle}</h1>
        {message && <p role="status">{message}</p>}
        <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
          {me.banned_at ? t.banned : t.noProfiles}
        </p>
        <DeletionStatusList requests={requests} />
        <form action={switchDemoUserAction} className="flex flex-col gap-2">
          <p className="font-semibold">{t.switchUser}</p>
          {others.map((u) => (
            <Button key={u.id} type="submit" name="userId" value={u.id} variant="outline">
              {u.display_name}
            </Button>
          ))}
        </form>
        <p className="text-muted-foreground">{t.reset}</p>
      </main>
    );
  }

  const selected = profiles[0];
  return (
    <AppShell profiles={profiles} selected={selected} active={null} path="/settings/deletion" switchProfile={switchProfileAction}>
      <DeletionScreen
        requests={requests}
        ownProfileId={profiles.find((p) => p.is_self)?.profile.id ?? null}
        notice={message}
        requestProfile={requestProfileDeletionAction}
        requestAccount={requestAccountDeletionAction}
      />
    </AppShell>
  );
}
