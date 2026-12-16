// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한, SCR-19 설정, SCR-21 알림 설정.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, InvitationSummary, PendingConsentRequest, ProfileMember, SubjectConsent } from "@/lib/data/types";
import { InviteCreateForm, type CreateInviteAction } from "../invite-create-form";
import { SubjectConsentForm } from "../subject-consent-form";
import { Card, Notice, PageTitle, Section, SoonButton } from "../ui";

type FormAction = (formData: FormData) => void | Promise<void>;

export type FamilyActions = {
  createInvitation: CreateInviteAction;
  cancelInvitation: FormAction;
  setPreset: FormAction;
  revoke: FormAction;
  grantConsent: FormAction;
  requestConsent: FormAction;
  resolveRequest: FormAction;
};

const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

/**
 * SCR-17 가족·권한(S4-4): 구성원과 프리셋, 관리자의 프리셋 바꾸기·권한 거두기(TR-1·TR-2), 초대 링크 만들기와 대기 중 초대,
 * 정보주체 본인 동의 상태(F-07-R9)와 본인이 받은 동의 요청 처리, 편집자의 동의 요청 보내기.
 */
export function FamilyScreen({
  selected,
  members,
  userId,
  isManager,
  invitations,
  consent,
  requests,
  notice,
  now,
  actions,
}: {
  selected: AccessibleProfile;
  members: ProfileMember[];
  userId: string;
  isManager: boolean;
  invitations: InvitationSummary[];
  consent: SubjectConsent;
  requests: PendingConsentRequest[];
  notice: string | null;
  /** 지금 시각(ISO). 초대 만료 표시용. */
  now: string;
  actions: FamilyActions;
}) {
  const t = ko.demo.family;
  const name = selected.profile.display_name;
  const nowMs = Date.parse(now);
  const consentMissing = !consent.sensitive || !consent.overseas_transfer;
  return (
    <>
      <PageTitle title={t.title} />
      <Notice message={notice} />

      {requests.length > 0 && (
        <Section id="family-requests" title={t.requestsTitle}>
          {requests.map((r) => (
            <Card key={r.id}>
              <p className="font-semibold">{t.requestFrom(r.requested_by_name)}</p>
              <SubjectConsentForm action={actions.resolveRequest} current={consent} hidden={{ requestId: r.id }} declinable />
            </Card>
          ))}
        </Section>
      )}

      <Section id="family-members" title={t.members(name)}>
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.user_id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {m.display_name}
                  {m.is_subject ? ` · ${t.subject}` : m.relation_label ? ` · ${m.relation_label}` : ""}
                </span>
                <span className="text-muted-foreground">
                  {m.can_edit ? ko.demo.canEdit : ko.demo.viewOnly}
                  {m.is_manager ? ` · ${t.manager}` : ""}
                </span>
              </div>
              {isManager && !m.is_subject && !m.is_manager && m.user_id !== userId && (
                <div className="flex flex-wrap gap-2">
                  <form action={actions.setPreset}>
                    <input type="hidden" name="userId" value={m.user_id} />
                    <input type="hidden" name="preset" value={m.can_edit ? "view" : "view_edit"} />
                    <Button type="submit" size="sm" variant="outline">
                      {m.can_edit ? t.toView : t.toViewEdit}
                    </Button>
                  </form>
                  <form action={actions.revoke}>
                    <input type="hidden" name="userId" value={m.user_id} />
                    <Button type="submit" size="sm" variant="outline">
                      {t.revoke}
                    </Button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
        {isManager && <p className="text-sm text-muted-foreground">{t.revokeHint}</p>}
      </Section>

      <Section id="family-consent" title={t.consentTitle(name)}>
        <p>{t.consentState(consent.sensitive, consent.overseas_transfer)}</p>
        {selected.is_self && consentMissing && <SubjectConsentForm action={actions.grantConsent} current={consent} />}
        {!selected.is_self && !consent.sensitive && (
          <>
            <p className="text-muted-foreground">{t.consentNeeded}</p>
            {selected.can_edit && (
              <form action={actions.requestConsent}>
                <Button type="submit" variant="outline" className="w-full">
                  {t.requestConsent}
                </Button>
              </form>
            )}
          </>
        )}
      </Section>

      <Section id="family-invite" title={t.inviteTitle}>
        {isManager ? <InviteCreateForm action={actions.createInvitation} /> : <p className="text-muted-foreground">{t.onlyManager}</p>}
        {isManager && invitations.length > 0 && (
          <>
            <h3 className="font-semibold">{t.pendingTitle}</h3>
            <ul className="flex flex-col gap-2">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                  <span>
                    {Date.parse(inv.expires_at) <= nowMs
                      ? `${t.presets[inv.preset]} · ${t.expired}`
                      : t.pendingItem(t.presets[inv.preset], dateTime.format(new Date(inv.expires_at)))}
                  </span>
                  <form action={actions.cancelInvitation}>
                    <input type="hidden" name="invitationId" value={inv.id} />
                    <Button type="submit" size="sm" variant="outline">
                      {t.cancelInvite}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}

export function SettingsScreen() {
  return (
    <>
      <PageTitle title={ko.demo.settings.title} back="/home" />
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.settings.consents} />
        <Button asChild variant="outline">
          <Link href="/notifications">{ko.demo.settings.notifications}</Link>
        </Button>
        <SoonButton label={ko.demo.settings.export} />
        <SoonButton label={ko.demo.settings.deletion} />
      </div>
      <Card>
        <p>{ko.demo.settings.demoData}</p>
      </Card>
    </>
  );
}

export function NotificationsScreen() {
  const toggles = [ko.demo.notifications.dose, ko.demo.notifications.missed, ko.demo.notifications.quiet];
  return (
    <>
      <PageTitle title={ko.demo.notifications.title} back="/settings" />
      <p>{ko.demo.notifications.intro}</p>
      <ul className="flex flex-col gap-2">
        {toggles.map((t) => (
          <li key={t} className="flex min-h-12 items-center justify-between rounded-lg border p-3">
            <span>{t}</span>
            <span className="text-muted-foreground">{ko.demo.soon}</span>
          </li>
        ))}
      </ul>
      <p className="rounded-lg bg-muted p-4 text-muted-foreground">{ko.demo.notifications.install}</p>
    </>
  );
}
