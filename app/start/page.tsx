import Link from "next/link";
import { FormMessage } from "@/app/form-message";
import { Button } from "@/components/ui/button";
import { GUIDE_PATH, LOGIN_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { hasSupabaseEnv } from "@/lib/supabase/env";
import { startWithoutAccount } from "./actions";

export default async function StartPage({ searchParams }: { searchParams: Promise<{ error?: string; deletion?: string }> }) {
  const { error, deletion } = await searchParams;
  const t = ko.start;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 px-6">
      <h1 className="text-2xl font-bold">{ko.appName}</h1>
      <FormMessage
        error={error === "session" ? t.sessionFailed : null}
        notice={deletion === "requested" ? ko.demo.notices.deletion_account : null}
      />
      {hasSupabaseEnv() ? (
        <>
          <p>{t.intro}</p>
          <p className="text-sm text-muted-foreground">{t.browserHint}</p>
          <form action={startWithoutAccount}>
            <Button type="submit" className="w-full">{t.continue}</Button>
          </form>
          <Link href={LOGIN_PATH} className="text-primary underline">{t.existing}</Link>
        </>
      ) : <p>{t.storageUnavailable}</p>}
      <Link href={GUIDE_PATH} className="text-primary underline">{ko.guide.title}</Link>
    </main>
  );
}
