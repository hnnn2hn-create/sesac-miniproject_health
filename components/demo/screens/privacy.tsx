// [MVP 전용 — 0b B-0에서 삭제] SCR-19 동의 상태·철회와 계정·프로필 삭제 요청·진행 상태(S5-2, F-11-R1·R3·R4·R5).
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { ConsentStatus, DeletionRequest } from "@/lib/data/types";
import { Card, Empty, Notice, PageTitle, Section } from "../ui";

type FormAction = (formData: FormData) => void | Promise<void>;

const dateTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
const at = (iso: string) => dateTime.format(new Date(iso));

/** 동의 상태·철회(F-11-R1). 이용약관은 계정 삭제로만 철회한다. 철회한 sensitive·overseas_transfer는 다시 동의할 수 있다. */
export function ConsentsScreen({
  consents,
  notice,
  withdraw,
  regrant,
}: {
  consents: ConsentStatus[];
  notice: string | null;
  withdraw: FormAction;
  regrant: FormAction;
}) {
  const t = ko.demo.privacy;
  return (
    <>
      <PageTitle title={t.consentsTitle} back="/settings" />
      <Notice message={notice} />
      <p>{ko.consent.disclaimer}</p>
      <p>{t.consentsIntro}</p>
      <p>{ko.consent.retention}</p>
      {consents.length === 0 && <Empty>{t.never}</Empty>}
      <ul className="flex flex-col gap-3">
        {consents.map(({ type, current }) => {
          const active = current !== null && current.withdrawn_at === null;
          return (
            <li key={type}>
              <Card>
                <div className="flex flex-col gap-2">
                  <h2 className="text-lg font-semibold">{ko.consent.items[type].title}</h2>
                  <p>
                    {current === null
                      ? t.never
                      : current.withdrawn_at === null
                        ? t.agreed(current.version, at(current.granted_at))
                        : t.withdrawnAt(at(current.withdrawn_at))}
                  </p>
                  <p className="text-muted-foreground">{ko.consent.effect[type]}</p>
                  {type === "terms" ? (
                    <Button asChild variant="outline">
                      <Link href="/settings/deletion">{t.toDeletion}</Link>
                    </Button>
                  ) : active ? (
                    <form action={withdraw}>
                      <input type="hidden" name="type" value={type} />
                      <Button type="submit" variant="outline" className="w-full">
                        {t.withdraw}
                      </Button>
                    </form>
                  ) : (
                    <form action={regrant}>
                      <input type="hidden" name="type" value={type} />
                      <Button type="submit" className="w-full">
                        {t.regrant}
                      </Button>
                    </form>
                  )}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** 삭제 진행 상태 목록(F-11-R4): 접수 시각, 즉시 노출 중단, 완전 삭제 예정일, 본인 계정이면 로그인 차단 상태. */
export function DeletionStatusList({ requests }: { requests: DeletionRequest[] }) {
  const t = ko.demo.privacy;
  if (requests.length === 0) return <Empty>{t.noRequests}</Empty>;
  return (
    <ul className="flex flex-col gap-2">
      {requests.map((r) => (
        <li key={r.profile_id}>
          <Card>
            <p className="font-semibold">{r.display_name}</p>
            <p>{t.requestedAt(at(r.requested_at))}</p>
            <p>{t.purgeDue(r.purge_due_on)}</p>
            {r.login_blocked !== null && <p>{r.login_blocked ? t.loginBlocked : t.loginPending}</p>}
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** 계정·프로필 삭제 요청(F-11-R3·R4). 확인란을 체크해야 보낼 수 있다. ownProfileId가 없으면(이미 요청) 프로필 삭제 칸을 숨긴다. */
export function DeletionScreen({
  requests,
  ownProfileId,
  notice,
  requestProfile,
  requestAccount,
}: {
  requests: DeletionRequest[];
  ownProfileId: string | null;
  notice: string | null;
  requestProfile: FormAction;
  requestAccount: FormAction;
}) {
  const t = ko.demo.privacy;
  return (
    <>
      <PageTitle title={t.deletionTitle} back="/settings" />
      <Notice message={notice} />
      <p>{t.deletionIntro}</p>
      <p className="text-muted-foreground">{t.exportFirst}</p>
      <Section id="deletion-status" title={t.statusTitle}>
        <DeletionStatusList requests={requests} />
      </Section>
      {ownProfileId && (
        <Section id="deletion-profile" title={t.profileSection}>
          <form action={requestProfile} className="flex flex-col gap-3 rounded-lg border p-4">
            <input type="hidden" name="profileId" value={ownProfileId} />
            <p>{t.profileHint}</p>
            <ConfirmBox id="confirm-profile" />
            <Button type="submit" variant="outline">
              {t.requestProfile}
            </Button>
          </form>
        </Section>
      )}
      <Section id="deletion-account" title={t.accountSection}>
        <form action={requestAccount} className="flex flex-col gap-3 rounded-lg border p-4">
          <p>{t.accountHint}</p>
          <ConfirmBox id="confirm-account" />
          <Button type="submit" variant="destructive">
            {t.requestAccount}
          </Button>
        </form>
      </Section>
    </>
  );
}

function ConfirmBox({ id }: { id: string }) {
  return (
    <label htmlFor={id} className="flex min-h-12 items-center gap-3">
      <input id={id} type="checkbox" name="confirm" required className="size-5 accent-teal-700" />
      <span>{ko.demo.privacy.confirm}</span>
    </label>
  );
}
