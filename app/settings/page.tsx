import Link from "next/link";
import { redirect } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { FormMessage } from "@/app/form-message";
import { AppShell } from "@/components/demo/app-shell";
import { SettingsScreen } from "@/components/demo/screens/people";
import { MissingStore } from "@/components/demo/ui";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { errorMessage, ko } from "@/lib/copy/ko";
import { isDemoMode } from "@/lib/demo/mode";
import { loadDemo } from "@/lib/demo/session";
import { getCurrentClaims } from "@/lib/supabase/server";
import { changePassword, requestAccountDeletion, signOut } from "./actions";

const inputClass = "rounded-md border border-slate-300 px-3 py-2 text-base";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; changed?: string }>;
}) {
  // [MVP 전용 — 0b B-0에서 삭제] 시연 모드: SCR-19 설정 뼈대(비밀번호 변경·로그아웃 없음).
  if (isDemoMode()) return <DemoSettingsPage />;

  const { claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);

  const { error, changed } = await searchParams;
  const t = ko.settings;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col gap-6 px-6 py-10">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <FormMessage error={errorMessage(error)} notice={changed ? t.changed : null} />
      {claims.is_anonymous === true ? <p className="text-sm text-muted-foreground">{ko.start.browserHint}</p> : <>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t.changePassword}</h2>
        <form action={changePassword} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm">
            {t.newPassword}
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              className={inputClass}
            />
            <span className="text-sm text-slate-500">{ko.login.passwordHint}</span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.confirmPassword}
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              className={inputClass}
            />
          </label>
          <button className="rounded-md bg-teal-700 px-4 py-2 font-semibold text-white">{t.submit}</button>
        </form>
      </section>
      <form action={signOut}>
        <button className="w-full rounded-md border border-slate-400 px-4 py-2 font-semibold">{t.signOut}</button>
      </form>
      </>}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t.deleteAccount}</h2>
        <form action={requestAccountDeletion} className="flex flex-col gap-3">
          <p className="text-sm text-slate-700">{t.deleteAccountHint}</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="confirm" required className="size-5" />
            {t.deleteConfirm}
          </label>
          <button className="rounded-md border border-red-700 px-4 py-2 font-semibold text-red-800">{t.deleteAccount}</button>
        </form>
      </section>
      <Link href={HOME_PATH} className="text-teal-800 underline">
        {t.back}
      </Link>
    </main>
  );
}

// [MVP 전용 — 0b B-0에서 삭제]
async function DemoSettingsPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active={null} path="/settings" switchProfile={switchProfileAction}>
      <SettingsScreen />
    </AppShell>
  );
}
