import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { ShareScreen } from "@/components/demo/screens/share";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { readCardLinks } from "@/lib/data/card";
import { readProfileContext } from "@/lib/data/home";
import { DEFAULT_SHARE_TTL_HOURS, SHARE_TTL_HOURS } from "@/lib/share/link";
import { createShareLinkAction, revokeShareLinkAction, unlockShareLinkAction } from "./actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function SharePage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const links = await readCardLinks(ctx.supabase, ctx.selected.profile.id, ctx.profiles);
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="home" path="/card/share" switchProfile={selectHomeProfile} coreOnly>
      {links ? <ShareScreen
        selected={ctx.selected}
        meId={ctx.claims.sub}
        links={links}
        now={new Date()}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        create={createShareLinkAction}
        revoke={revokeShareLinkAction}
        unlock={unlockShareLinkAction}
        ttlOptions={SHARE_TTL_HOURS}
        defaultTtl={DEFAULT_SHARE_TTL_HOURS}
      /> : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
