// [MVP 전용 — 0b B-0에서 삭제] SCR-18 초대 수락(S4-4, F-07-R1·R9). 초대한 사람 이름·프리셋·만료와 정보주체 본인 동의 상태를 보이고,
// 수락은 서버 동작(accept_invitation과 같은 규칙)으로만 한다. 응답 헤더 3종(no-store·no-referrer·noindex)은 proxy.ts가 붙인다.
// 시연에서는 로그인 화면 대신 "지금 사용하는 사람(시연)"을 바꿔 다른 사람으로 수락해 본다.
import type { Metadata } from "next";
import { acceptInvitationAction, switchInviteUserAction } from "@/app/family/actions";
import { Button } from "@/components/ui/button";
import { Card, MissingStore, Notice, PageTitle } from "@/components/demo/ui";
import { ko, noticeMessage } from "@/lib/copy/ko";
import { listDemoUsers, loadDemo } from "@/lib/demo/session";

export const metadata: Metadata = {
  title: ko.demo.invite.title,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ notice?: string | string[] }> };

export default async function InvitePage({ params, searchParams }: Props) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { token } = await params;
  const { notice } = await searchParams;
  const t = ko.demo.invite;
  const inv = await ctx.repo.getInvitation(token);
  const users = listDemoUsers();
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 px-5 py-8">
      <PageTitle title={t.title} />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2 text-sm">
        <span>{ko.demo.actingUser}</span>
        {users.map((u) => (
          <form key={u.id} action={switchInviteUserAction}>
            <input type="hidden" name="userId" value={u.id} />
            <input type="hidden" name="token" value={token} />
            <Button
              type="submit"
              size="sm"
              variant={u.id === ctx.me.id ? "default" : "outline"}
              aria-current={u.id === ctx.me.id ? "true" : undefined}
            >
              {u.display_name}
            </Button>
          </form>
        ))}
      </div>
      <Notice message={noticeMessage(typeof notice === "string" ? notice : undefined)} />
      {inv.status !== "ok" ? (
        <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
          {t.status[inv.status]}
        </p>
      ) : (
        <Card>
          <p className="text-lg font-semibold">{t.intro(inv.inviter_name ?? "", inv.profile_display_name ?? "")}</p>
          <p>{t.preset(ko.demo.family.presets[inv.preset ?? "view"])}</p>
          {inv.expires_at && <p className="text-muted-foreground">{t.until(dateTime.format(new Date(inv.expires_at)))}</p>}
          {inv.subject_consent && (
            <p>
              {t.subjectConsent}: {ko.demo.family.consentState(inv.subject_consent.sensitive, inv.subject_consent.overseas_transfer)}
            </p>
          )}
          <p className="text-sm text-muted-foreground">{t.leakHint}</p>
          <form action={acceptInvitationAction}>
            <input type="hidden" name="token" value={token} />
            <Button type="submit" className="w-full">
              {t.accept}
            </Button>
          </form>
        </Card>
      )}
    </main>
  );
}
