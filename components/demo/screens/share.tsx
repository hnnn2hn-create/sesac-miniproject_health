// [MVP 전용 — 0b B-0에서 삭제] SCR-09 공유 관리(WF-4): bearer 경고, 링크 만들기(can_edit), 발급한 링크(상태·열람 수), 폐기·잠금 해제.
// 폐기는 생성자·정보주체 본인·is_manager, 잠금 해제는 생성자만(F-04-R14). 서버(저장소·DB 함수)도 같은 규칙으로 다시 검사한다.
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, ShareLinkSummary } from "@/lib/data/types";
import { kstDate, kstTime } from "@/lib/date/kst";
import { shareLinkState } from "@/lib/share/link";
import { type CreateShareAction, ShareCreateForm } from "../share-create-form";
import { Empty, Notice, PageTitle, Section } from "../ui";

type FormAction = (formData: FormData) => Promise<void>;

const when = (iso: string) => `${kstDate(new Date(iso))} ${kstTime(iso)}`;

export function ShareScreen({
  selected,
  meId,
  links,
  now,
  notice = null,
  create,
  revoke,
  unlock,
  ttlOptions,
  defaultTtl,
}: {
  selected: AccessibleProfile;
  meId: string;
  links: ShareLinkSummary[];
  now: Date;
  notice?: string | null;
  create: CreateShareAction;
  revoke: FormAction;
  unlock: FormAction;
  ttlOptions: readonly number[];
  defaultTtl: number;
}) {
  const t = ko.demo.share;
  return (
    <>
      <PageTitle title={t.title} back="/card" />
      <p role="note" className="rounded-lg bg-warning p-4 font-semibold text-warning-foreground" data-testid="share-bearer">
        {t.bearer}
      </p>
      <Notice message={notice} />
      <p className="text-muted-foreground">{t.snapshotNote}</p>
      <ShareCreateForm profileId={selected.profile.id} action={create} ttlOptions={ttlOptions} defaultTtl={defaultTtl} canEdit={selected.can_edit} />
      <Section id="share-issued" title={t.issued}>
        {links.length === 0 ? (
          <Empty>{t.noLinks}</Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {links.map((l) => {
              const state = shareLinkState(l, now);
              return (
                <li key={l.id} className="flex flex-col gap-1 rounded-lg border p-3" data-testid="share-link" data-state={state}>
                  <p className="font-semibold">
                    {t.state[state]}
                    {l.has_pin ? ` · ${t.pinOn}` : ""}
                  </p>
                  <p>{t.createdAt(when(l.created_at))} · {t.expiresAt(when(l.expires_at))}</p>
                  <p className="text-muted-foreground">
                    {t.createdBy(l.created_by_name)} · {t.views(l.view_count)}
                    {l.pin_fail_count > 0 ? ` · ${t.pinFails(l.pin_fail_count)}` : ""}
                  </p>
                  {l.snapshot_purged_at && <p className="text-muted-foreground">{t.purged}</p>}
                  <div className="flex gap-2">
                    {state !== "revoked" && (
                      <form action={revoke}>
                        <input type="hidden" name="linkId" value={l.id} />
                        <Button type="submit" variant="outline" size="sm">
                          {t.revoke}
                        </Button>
                      </form>
                    )}
                    {state === "locked" && selected.can_edit && l.created_by === meId && (
                      <form action={unlock}>
                        <input type="hidden" name="linkId" value={l.id} />
                        <Button type="submit" variant="outline" size="sm">
                          {t.unlock}
                        </Button>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </>
  );
}
