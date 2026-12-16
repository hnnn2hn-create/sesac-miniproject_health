// SCR-19 동의 상태·철회(S5-2, F-11-R1). 실제 모드는 /consent 화면이 같은 일을 한다(Supabase).
import { redirect } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ConsentsScreen } from "@/components/demo/screens/privacy";
import { MissingStore } from "@/components/demo/ui";
import { CONSENT_PATH } from "@/lib/auth/routes";
import { noticeMessage } from "@/lib/copy/ko";
import { isDemoMode } from "@/lib/demo/mode";
import { loadDemo } from "@/lib/demo/session";
import { regrantConsentAction, withdrawConsentAction } from "../privacy-actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SettingsConsentsPage({ searchParams }: Props) {
  if (!isDemoMode()) redirect(CONSENT_PATH);
  // [MVP 전용 — 0b B-0에서 삭제] 시연 모드
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  return (
    <AppShell {...ctx} active={null} path="/settings/consents" switchProfile={switchProfileAction}>
      <ConsentsScreen
        consents={await ctx.repo.listMyConsents()}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        withdraw={withdrawConsentAction}
        regrant={regrantConsentAction}
      />
    </AppShell>
  );
}
