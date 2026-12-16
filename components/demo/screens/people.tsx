// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한, SCR-19 설정, SCR-21 알림 설정.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { ReactNode } from "react";
import type { AccessibleProfile, InvitationSummary, NotificationSettings, PendingConsentRequest, ProfileMember, SubjectConsent } from "@/lib/data/types";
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
  localOnly = false,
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
  localOnly?: boolean;
}) {
  const t = ko.demo.family;
  const name = selected.profile.display_name;
  const nowMs = Date.parse(now);
  const consentMissing = !consent.sensitive || (!localOnly && !consent.overseas_transfer);
  return (
    <>
      <PageTitle title={t.title} />
      <Notice message={notice} />

      {requests.length > 0 && (
        <Section id="family-requests" title={t.requestsTitle}>
          {requests.map((r) => (
            <Card key={r.id}>
              <p className="font-semibold">{t.requestFrom(r.requested_by_name)}</p>
              <SubjectConsentForm action={actions.resolveRequest} current={consent} hidden={{ requestId: r.id, profileId: selected.profile.id }} allowOverseas={!localOnly && r.types.includes("overseas_transfer")} declinable />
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
                    <input type="hidden" name="profileId" value={selected.profile.id} />
                    <input type="hidden" name="userId" value={m.user_id} />
                    <input type="hidden" name="preset" value={m.can_edit ? "view" : "view_edit"} />
                    <Button type="submit" size="sm" variant="outline">
                      {m.can_edit ? t.toView : t.toViewEdit}
                    </Button>
                  </form>
                  <form action={actions.revoke}>
                    <input type="hidden" name="profileId" value={selected.profile.id} />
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
        <p>{localOnly ? t.sensitiveState(consent.sensitive) : t.consentState(consent.sensitive, consent.overseas_transfer)}</p>
        {selected.is_self && consentMissing && <SubjectConsentForm action={actions.grantConsent} current={consent} hidden={{ profileId: selected.profile.id }} allowOverseas={!localOnly} />}
        {!selected.is_self && !consent.sensitive && (
          <>
            <p className="text-muted-foreground">{t.consentNeeded}</p>
            {selected.can_edit && (
              <form action={actions.requestConsent}>
                <input type="hidden" name="profileId" value={selected.profile.id} />
                <Button type="submit" variant="outline" className="w-full">
                  {t.requestConsent}
                </Button>
              </form>
            )}
          </>
        )}
      </Section>

      <Section id="family-invite" title={t.inviteTitle}>
        {isManager ? <InviteCreateForm action={actions.createInvitation} profileId={selected.profile.id} /> : <p className="text-muted-foreground">{t.onlyManager}</p>}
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
                    <input type="hidden" name="profileId" value={selected.profile.id} />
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
        <Button asChild variant="outline">
          <Link href="/settings/consents">{ko.demo.settings.consents}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/notifications">{ko.demo.settings.notifications}</Link>
        </Button>
        <SoonButton label={ko.demo.settings.export} />
        <Button asChild variant="outline">
          <Link href="/settings/deletion">{ko.demo.settings.deletion}</Link>
        </Button>
      </div>
      <Card>
        <p>{ko.demo.settings.demoData}</p>
      </Card>
    </>
  );
}

const checkClass = "size-5 accent-teal-700";
const timeClass = "rounded-md border border-slate-300 px-2 py-1 text-base";

/** SCR-21 알림 설정(F-15-R1·R3·R8): 프로필·종류별 켜기, 조용한 시간, 이 기기 구독과 설치 안내. */
export function NotificationsScreen({
  settings,
  publicKey,
  notice,
  save,
  device,
  demoRun,
}: {
  settings: NotificationSettings;
  publicKey: string | null;
  notice: string | null;
  save: (formData: FormData) => Promise<void>;
  /** 이 기기 구독(클라이언트 부품). 화면 테스트에서는 비울 수 있다. */
  device?: ReactNode;
  demoRun?: ReactNode;
}) {
  const t = ko.demo.notifications;
  return (
    <>
      <PageTitle title={t.title} back="/settings" />
      <Notice message={notice} />
      <p>{t.intro}</p>
      {settings.profiles.map((s) => {
        const id = `notify-${s.profile.profile.id}`;
        return (
          <Section key={id} id={id} title={t.profileSection(s.profile.profile.display_name)}>
            <form action={save} className="flex flex-col gap-3 rounded-lg border p-4">
              <input type="hidden" name="profileId" value={s.profile.profile.id} />
              <label className="flex min-h-12 items-center justify-between gap-3">
                <span>{t.dose}</span>
                <input type="checkbox" name="dose" defaultChecked={s.dose} className={checkClass} />
              </label>
              {s.profile.is_self ? (
                <p className="text-muted-foreground">{t.selfHint}</p>
              ) : (
                <>
                  <label className="flex min-h-12 items-center justify-between gap-3">
                    <span>{t.missed}</span>
                    <input type="checkbox" name="missed_dose" defaultChecked={s.missed_dose} className={checkClass} />
                  </label>
                  <fieldset className="flex flex-col gap-2">
                    <legend>{t.quiet}</legend>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2">
                        {t.quietStart}
                        <input type="time" name="quiet_start" defaultValue={s.quiet_start} required className={timeClass} />
                      </label>
                      <label className="flex items-center gap-2">
                        {t.quietEnd}
                        <input type="time" name="quiet_end" defaultValue={s.quiet_end} required className={timeClass} />
                      </label>
                    </div>
                  </fieldset>
                </>
              )}
              {s.profile.is_self && (
                <>
                  <input type="hidden" name="quiet_start" value={s.quiet_start} />
                  <input type="hidden" name="quiet_end" value={s.quiet_end} />
                </>
              )}
              <Button type="submit">{t.save}</Button>
            </form>
          </Section>
        );
      })}
      <Section id="notify-device" title={t.device}>
        <p className="text-muted-foreground">{t.subscriptionCount(settings.subscription_count)}</p>
        {device ?? (!publicKey && <p className="rounded-lg bg-warning p-4 text-warning-foreground">{t.notConfigured}</p>)}
      </Section>
      {demoRun && (
        <Section id="notify-demo" title={t.demoRun}>
          {demoRun}
        </Section>
      )}
    </>
  );
}
