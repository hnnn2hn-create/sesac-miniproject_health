import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { AppShell } from "@/components/demo/app-shell";
import { HomeScreen } from "@/components/demo/screens/home";
import { Button } from "@/components/ui/button";
import { CONSENT_PATH, GUIDE_PATH, START_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { ACTIVE_PROFILE_COOKIE, readAccessibleProfiles, readHomeRecords } from "@/lib/data/home";
import { kstDate } from "@/lib/date/kst";
import { getCurrentClaims } from "@/lib/supabase/server";
import { createHomeProfile, selectHomeProfile } from "./actions";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);

  const [profiles, jar, params] = await Promise.all([
    readAccessibleProfiles(supabase, claims.sub).catch(() => null),
    cookies(),
    searchParams,
  ]);
  const today = kstDate(new Date());
  const self = profiles?.find(p => p.is_self);
  const selected = profiles?.find(p => p.profile.id === jar.get(ACTIVE_PROFILE_COOKIE)?.value) ?? profiles?.[0];
  if (!profiles || !selected) {
    const t = ko.home;
    return (
      <main className="mx-auto flex max-w-lg flex-col gap-5 px-5 py-10">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        {!profiles ? <FormMessage error={t.loadFailed} /> : (
          <form action={createHomeProfile} className="flex flex-col gap-4">
            <h2 className="text-lg font-bold">{t.createProfile}</h2>
            <FormMessage error={params.error === "invalidProfile" ? t.invalidProfile : params.error === "saveProfile" ? t.saveProfileFailed : null} />
            <label className="flex flex-col gap-1">
              {t.profileName}
              <input name="displayName" required maxLength={80} className="rounded-lg border px-3 py-2" />
            </label>
            <label className="flex flex-col gap-1">
              {t.birthDate}
              <input name="birthDate" type="date" max={today} required className="rounded-lg border px-3 py-2" />
            </label>
            <Button type="submit">{t.saveProfile}</Button>
          </form>
        )}
        <Link href={GUIDE_PATH} className="text-primary underline">{ko.guide.title}</Link>
        <Link href={SETTINGS_PATH} className="text-primary underline">{t.settings}</Link>
      </main>
    );
  }

  const records = await readHomeRecords(supabase, selected, profiles, today).catch(() => null);
  return (
    <AppShell profiles={profiles} selected={selected} active="home" path="/home" switchProfile={selectHomeProfile} coreOnly>
      <nav aria-label={ko.home.title} className="flex flex-wrap gap-2 text-primary underline">
        <Link href={CONSENT_PATH} className="rounded-lg px-2 py-1 font-semibold">{ko.home.consent}</Link>
        <Link href={GUIDE_PATH} className="rounded-lg px-2 py-1 font-semibold">{ko.guide.title}</Link>
      </nav>
      {records ? (
        <HomeScreen
          me={{ id: claims.sub, display_name: self?.profile.display_name ?? ko.home.guestName }}
          selected={selected}
          {...records}
          readOnly
        />
      ) : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
