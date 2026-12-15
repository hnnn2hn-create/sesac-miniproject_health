// [MVP 전용 — 0b B-0에서 삭제] SCR-09 공유 관리(S3-2): 링크 만들기·발급한 링크·폐기·잠금 해제.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ShareScreen } from "@/components/demo/screens/share";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";
import { DEFAULT_SHARE_TTL_HOURS, SHARE_TTL_HOURS } from "@/lib/share/link";
import { createShareLinkAction, revokeShareLinkAction, unlockShareLinkAction } from "./actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SharePage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const links = await ctx.repo.listShareLinks(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="home" path="/card/share" switchProfile={switchProfileAction}>
      <ShareScreen
        selected={ctx.selected}
        meId={ctx.me.id}
        links={links}
        now={new Date()}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        create={createShareLinkAction}
        revoke={revokeShareLinkAction}
        unlock={unlockShareLinkAction}
        ttlOptions={SHARE_TTL_HOURS}
        defaultTtl={DEFAULT_SHARE_TTL_HOURS}
      />
    </AppShell>
  );
}
