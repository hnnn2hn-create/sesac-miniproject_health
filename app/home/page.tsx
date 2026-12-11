import Link from "next/link";
import { redirect } from "next/navigation";
import { CONSENT_PATH, LOGIN_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { getCurrentClaims } from "@/lib/supabase/server";

// 보호 경로. proxy.ts가 먼저 막지만 화면에서도 인가를 다시 검사한다(NFR-04).
export default async function HomePage() {
  const { claims } = await getCurrentClaims();
  if (!claims) redirect(LOGIN_PATH);

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-6 py-10">
      <h1 className="text-2xl font-bold">{ko.home.title}</h1>
      <p className="text-sm text-slate-600">
        {ko.home.signedInAs}: {typeof claims.email === "string" ? claims.email : ""}
      </p>
      <Link href={CONSENT_PATH} className="text-teal-800 underline">
        {ko.home.consent}
      </Link>
      <Link href={SETTINGS_PATH} className="text-teal-800 underline">
        {ko.home.settings}
      </Link>
    </main>
  );
}
