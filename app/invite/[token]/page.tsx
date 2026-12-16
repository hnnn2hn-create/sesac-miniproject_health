import type { Metadata } from "next";
import { acceptInvitationAction, startForInvitationAction } from "@/app/family/actions";
import { Button } from "@/components/ui/button";
import { Card, Notice, PageTitle } from "@/components/demo/ui";
import { ko, noticeMessage } from "@/lib/copy/ko";
import type { AccessPreset, InvitationStatus } from "@/lib/data/types";
import { isTokenShaped } from "@/lib/share/link";
import { getCurrentClaims } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: ko.demo.invite.title,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
type InviteRow = {
  status: InvitationStatus;
  inviter_name: string | null;
  profile_display_name: string | null;
  preset: AccessPreset | null;
  expires_at: string | null;
  subject_has_sensitive: boolean | null;
};

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ notice?: string | string[]; error?: string }>;
};

export default async function InvitePage({ params, searchParams }: Props) {
  const { token } = await params;
  const { notice, error: startError } = await searchParams;
  const t = ko.demo.invite;
  const valid = isTokenShaped(token);
  const { claims, supabase } = valid ? await getCurrentClaims() : { claims: null, supabase: null };
  const response = claims && supabase ? await supabase.rpc("get_invitation", { p_token: token }) : null;
  const invite = response?.error ? null : (response?.data?.[0] as InviteRow | undefined);
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-5 py-8">
      <PageTitle title={t.title} />
      <Notice message={noticeMessage(typeof notice === "string" ? notice : undefined)} />
      {valid && !claims ? (
        <Card>
          <p>{ko.start.intro}</p>
          <p className="text-sm text-muted-foreground">{ko.start.browserHint}</p>
          {startError === "session" && <p role="alert">{ko.start.sessionFailed}</p>}
          <form action={startForInvitationAction}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit" className="mt-3 w-full">{ko.start.continue}</Button>
          </form>
        </Card>
      ) : !invite || invite.status !== "ok" ? (
        <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
          {t.status[invite?.status ?? "not_found"] ?? t.status.not_found}
        </p>
      ) : (
        <Card>
          <p className="text-lg font-semibold">{t.intro(invite.inviter_name ?? "", invite.profile_display_name ?? "")}</p>
          <p>{t.preset(ko.demo.family.presets[invite.preset ?? "view"])}</p>
          {invite.expires_at && <p className="text-muted-foreground">{t.until(dateTime.format(new Date(invite.expires_at)))}</p>}
          <p>{t.subjectConsent} · {ko.demo.family.sensitiveState(Boolean(invite.subject_has_sensitive))}</p>
          <p className="text-sm text-muted-foreground">{t.leakHint}</p>
          <form action={acceptInvitationAction}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit" className="w-full">{t.accept}</Button>
          </form>
        </Card>
      )}
    </main>
  );
}
