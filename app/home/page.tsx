import Link from "next/link";
import { redirect } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { HomeScreen } from "@/components/demo/screens/home";
import { MissingStore } from "@/components/demo/ui";
import { CONSENT_PATH, LOGIN_PATH, SETTINGS_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { kstDate } from "@/lib/date/kst";
import { isDemoMode } from "@/lib/demo/mode";
import { loadDemo } from "@/lib/demo/session";
import { getCurrentClaims } from "@/lib/supabase/server";

// 보호 경로. proxy.ts가 먼저 막지만 화면에서도 인가를 다시 검사한다(NFR-04).
export default async function HomePage() {
  // [MVP 전용 — 0b B-0에서 삭제] 시연 모드: 로그인 없이 seed의 현재 사용자로 본다(ACC-7).
  if (isDemoMode()) return <DemoHomePage />;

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

// [MVP 전용 — 0b B-0에서 삭제] SCR-02 홈(시연).
async function DemoHomePage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const id = ctx.selected.profile.id;
  const [doses, documents] = await Promise.all([ctx.repo.listDosesOn(id, kstDate(new Date())), ctx.repo.listDocuments(id)]);
  return (
    <AppShell {...ctx} active="home" path="/home" switchProfile={switchProfileAction}>
      <HomeScreen
        me={ctx.me}
        selected={ctx.selected}
        doses={doses}
        pendingDocs={documents.filter(
          (d) =>
            d.status === "needs_review" ||
            d.status === "manual" ||
            d.status === "extracting" ||
            (d.status === "failed" && d.failure_code === "extract_failed"),
        )}
      />
    </AppShell>
  );
}
