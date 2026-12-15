// [MVP 전용 — 0b B-0에서 삭제] SCR-02 홈(WF-1): 확인 필요 서류, 오늘의 복약, 서류 찍기·요약 카드.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, HealthDocument, UserAccount } from "@/lib/data/types";
import { kstTime } from "@/lib/date/kst";
import { Card, Empty, Section } from "../ui";

type Props = {
  me: UserAccount;
  selected: AccessibleProfile;
  doses: DoseWithLog[];
  /** 확인·직접 입력이 필요한 서류(needs_review, manual, 추출 실패)와 정리 중인 서류. */
  pendingDocs: HealthDocument[];
};

export function HomeScreen({ me, selected, doses, pendingDocs }: Props) {
  const unconfirmedDocs = pendingDocs.filter((d) => d.status !== "extracting" && d.status !== "verifying").length;
  const done = doses.filter((d) => d.log).length;
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold">{ko.demo.greeting(me.display_name)}</h1>
        <p className="text-muted-foreground">{ko.demo.viewing(selected.profile.display_name)}</p>
      </div>

      <Card>
        <p className="font-semibold">{unconfirmedDocs > 0 ? ko.demo.home.unconfirmedDocs(unconfirmedDocs) : ko.demo.home.noUnconfirmed}</p>
        {pendingDocs.length > 0 && (
          <ul className="mt-2 flex flex-col gap-2" data-testid="pending-docs">
            {pendingDocs.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  {ko.demo.upload.types[d.document_type]} · {ko.demo.home.pendingStatus[d.status] ?? d.status}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/documents/${encodeURIComponent(d.id)}/review`}>{ko.demo.home.openDoc}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Section id="home-doses" title={`${ko.demo.home.todayDoses} · ${ko.demo.home.doseSummary(done, doses.length)}`}>
        {doses.length === 0 ? (
          <Empty>{ko.demo.home.noDoses}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {doses.map(({ dose, medication, log }) => (
              <li key={dose.id} className="flex flex-col rounded-lg border p-3">
                <span className="font-semibold">
                  {kstTime(dose.scheduled_at)} {medication.drug_name_raw}
                </span>
                <span className={log ? "text-primary" : "text-muted-foreground"}>
                  {log ? ko.demo.dose.checkedBy(log.checked_by_name, kstTime(log.taken_at)) : ko.demo.dose.notChecked}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Button asChild variant="outline">
          <Link href="/meds">{ko.demo.tabs.meds} →</Link>
        </Button>
      </Section>

      <div className="grid grid-cols-2 gap-3">
        {selected.can_edit ? (
          <Button asChild size="lg">
            <Link href="/documents/new">{ko.demo.home.takePhoto}</Link>
          </Button>
        ) : (
          <Button size="lg" disabled>
            {ko.demo.home.takePhoto}
          </Button>
        )}
        <Button asChild size="lg" variant="secondary">
          <Link href="/card">{ko.demo.home.card}</Link>
        </Button>
      </div>

      <Section id="home-more" title={ko.demo.home.more}>
        <div className="grid grid-cols-2 gap-3">
          <Button asChild variant="outline">
            <Link href="/symptoms">{ko.demo.home.symptoms}</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/self-reports">{ko.demo.home.selfReports}</Link>
          </Button>
        </div>
      </Section>
    </>
  );
}
