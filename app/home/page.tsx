import Link from "next/link";
import { redirect } from "next/navigation";
import { CONSENT_PATH, LOGIN_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { isDemoMode } from "@/lib/demo/mode";
import { getCurrentClaims } from "@/lib/supabase/server";
import { DemoHome } from "./demo-home";

type Props = { searchParams: Promise<{ profile?: string | string[] }> };

// 보호 경로. proxy.ts가 먼저 막지만 화면에서도 인가를 다시 검사한다(NFR-04).
export default async function HomePage({ searchParams }: Props) {
  // [MVP 전용 — 0b B-0에서 삭제] 시연 모드: 로그인 없이 seed의 현재 사용자로 본다(ACC-7).
  if (isDemoMode()) {
    const { profile } = await searchParams;
    return <DemoHome profileId={typeof profile === "string" ? profile : undefined} />;
  }

  const { claims } = await getCurrentClaims();
  if (!claims) redirect(LOGIN_PATH);

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-6 py-10">
      <h1 className="text-2xl font-bold">{ko.home.title}</h1>
      <p className="text-muted-foreground">
        {ko.home.signedInAs}: {typeof claims.email === "string" ? claims.email : ""}
      </p>
      <Link href={CONSENT_PATH} className="text-primary underline">
        {ko.home.consent}
      </Link>
      <Link href={SETTINGS_PATH} className="text-primary underline">
        {ko.home.settings}
      </Link>
    </main>
  );
}
