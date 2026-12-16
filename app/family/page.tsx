// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한(S4-4): 초대 링크 만들기, 프리셋 바꾸기·권한 거두기, 정보주체 동의·동의 요청.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { FamilyScreen } from "@/components/demo/screens/people";
import { MissingStore } from "@/components/demo/ui";
import { noticeMessage } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";
import {
  cancelInvitationAction,
  createInvitationAction,
  grantSubjectConsentAction,
  requestSubjectConsentAction,
  resolveConsentRequestAction,
  revokeMemberAction,
  setMemberPresetAction,
} from "./actions";

type Props = { searchParams: Promise<{ notice?: string | string[] }> };

export default async function FamilyPage({ searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { notice } = await searchParams;
  const id = ctx.selected.profile.id;
  const [members, invitations, consent, requests] = await Promise.all([
    ctx.repo.listProfileMembers(id),
    ctx.repo.listInvitations(id),
    ctx.repo.getSubjectConsent(id),
    ctx.repo.listMyConsentRequests(),
  ]);
  const isManager = members.some((m) => m.user_id === ctx.me.id && m.is_manager);
  return (
    <AppShell {...ctx} active="family" path="/family" switchProfile={switchProfileAction}>
      <FamilyScreen
        selected={ctx.selected}
        members={members}
        userId={ctx.me.id}
        isManager={isManager}
        invitations={invitations}
        consent={consent}
        requests={requests.filter((r) => r.profile_id === id)}
        notice={noticeMessage(typeof notice === "string" ? notice : undefined)}
        now={new Date().toISOString()}
        actions={{
          createInvitation: createInvitationAction,
          cancelInvitation: cancelInvitationAction,
          setPreset: setMemberPresetAction,
          revoke: revokeMemberAction,
          grantConsent: grantSubjectConsentAction,
          requestConsent: requestSubjectConsentAction,
          resolveRequest: resolveConsentRequestAction,
        }}
      />
    </AppShell>
  );
}
