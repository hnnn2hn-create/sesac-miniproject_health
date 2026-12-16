import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { FamilyScreen } from "@/components/demo/screens/people";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { readFamily } from "@/lib/data/family";
import { readProfileContext } from "@/lib/data/home";
import {
  cancelInvitationAction, createInvitationAction, grantSubjectConsentAction, requestSubjectConsentAction,
  resolveConsentRequestAction, revokeMemberAction, setMemberPresetAction,
} from "./actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function FamilyPage({ searchParams }: Props) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  const { notice } = await searchParams;
  const family = await readFamily(ctx.supabase, ctx.selected, ctx.profiles, ctx.claims.sub).catch(() => null);
  return (
    <AppShell profiles={ctx.profiles} selected={ctx.selected} active="family" path="/family" switchProfile={selectHomeProfile} coreOnly>
      {family ? (
        <FamilyScreen
          selected={ctx.selected}
          userId={ctx.claims.sub}
          {...family}
          localOnly
          notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
          now={new Date().toISOString()}
          actions={{
            createInvitation: createInvitationAction, cancelInvitation: cancelInvitationAction,
            setPreset: setMemberPresetAction, revoke: revokeMemberAction, grantConsent: grantSubjectConsentAction,
            requestConsent: requestSubjectConsentAction, resolveRequest: resolveConsentRequestAction,
          }}
        />
      ) : <FormMessage error={ko.home.loadFailed} />}
    </AppShell>
  );
}
