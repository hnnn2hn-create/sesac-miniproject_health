// [MVP 전용 — 0b B-0에서 삭제] SCR-06 타임라인, SCR-07 기록 상세, SCR-08 요약 카드(WF-3), SCR-09 공유 관리(WF-4).
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, HealthRecord, Medication, RecordDetail, SelfReport, Symptom } from "@/lib/data/types";
import { Card, Empty, PageTitle, Section, SoonButton, ViewOnlyHint } from "../ui";

function deptOf(r: HealthRecord): string {
  return r.department_raw ?? ko.demo.timeline.unknownDept;
}

export function TimelineScreen({
  selected,
  records,
  dept,
}: {
  selected: AccessibleProfile;
  records: HealthRecord[];
  dept: string | null;
}) {
  const depts = [...new Set(records.map(deptOf))];
  const shown = dept ? records.filter((r) => deptOf(r) === dept) : records;
  const chip = (label: string, href: string, active: boolean) => (
    <Button key={label} asChild size="sm" variant={active ? "default" : "outline"}>
      <Link href={href} aria-current={active ? "true" : undefined}>
        {label}
      </Link>
    </Button>
  );
  return (
    <>
      <PageTitle title={`${ko.demo.timeline.title} · ${selected.profile.display_name}`} />
      {depts.length > 0 && (
        <nav aria-label="진료과" className="flex flex-wrap gap-2">
          {chip(ko.demo.timeline.all, "/timeline", dept === null)}
          {depts.map((d) => chip(d, `/timeline?dept=${encodeURIComponent(d)}`, dept === d))}
        </nav>
      )}
      {shown.length === 0 ? (
        <Empty>{ko.demo.timeline.empty}</Empty>
      ) : (
        <ol className="flex flex-col gap-2">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/timeline/${encodeURIComponent(r.id)}`} className="block rounded-lg border p-4 hover:bg-muted">
                <span className="block text-muted-foreground">{r.occurred_on}</span>
                <span className="block font-semibold">{r.title}</span>
                <span className="block">{r.institution_name}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

export function RecordDetailScreen({ detail }: { detail: RecordDetail | null }) {
  if (!detail) {
    return (
      <>
        <PageTitle title={ko.demo.record.title} back="/timeline" />
        <Empty>{ko.demo.record.notFound}</Empty>
      </>
    );
  }
  const { record, document, medications } = detail;
  const rows: [string, string][] = [
    [ko.demo.record.date, record.occurred_on],
    [ko.demo.record.institution, record.institution_name],
    [ko.demo.record.department, deptOf(record)],
  ];
  return (
    <>
      <PageTitle title={record.title} back="/timeline" />
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {document && <p className="mt-2 text-primary">[{ko.demo.record.sourceLabel(document.issued_at ?? "", document.institution_name ?? "")}]</p>}
      </Card>
      <Section id="record-meds" title={ko.demo.record.meds}>
        {medications.length === 0 ? (
          <Empty>{ko.demo.meds.empty}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {medications.map((m) => (
              <li key={m.id} className="rounded-lg border p-3">
                <p className="font-semibold">{m.drug_name_raw}</p>
                <p>{ko.demo.schedule.dose(m.dose_per_time, m.dose_unit, m.times_per_day)} · {m.total_days}일</p>
                <p className="text-muted-foreground">{m.instructions_raw}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.record.original} />
        <SoonButton label={ko.demo.record.reportPrivacy} />
        <SoonButton label={ko.demo.record.reportValue} />
      </div>
    </>
  );
}

function ageOn(birth: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  return today.slice(5) < birth.slice(5) ? years - 1 : years;
}

type CardProps = {
  selected: AccessibleProfile;
  today: string;
  medications: Medication[];
  records: HealthRecord[];
  selfReports: SelfReport[];
  symptoms: Symptom[];
};

/**
 * 요약 카드 화면 뼈대. 확정 기록만 쓰고 AI 문장은 없다(F-04). 결정적 집계·PDF·공유는 S3-1·S3-2에서 채운다.
 * 블록 순서와 고정 문구 위치는 WF-3·PRD 6.3을 따른다.
 */
export function SummaryCardScreen({ selected, today, medications, records, selfReports, symptoms }: CardProps) {
  const p = selected.profile;
  const active = medications.filter((m) => m.status === "active");
  const recordById = new Map(records.map((r) => [r.id, r]));
  const reports = selfReports.filter((r) => r.include_in_card);
  const notes = symptoms.filter((s) => s.include_in_card);
  return (
    <>
      <PageTitle title={`${ko.demo.card.title} · ${p.display_name} · ${ko.demo.card.age(ageOn(p.birth_date, today))}`} back="/home" />
      <article className="flex flex-col gap-5 rounded-lg border-2 p-4">
        <Section id="card-a" title={ko.demo.card.blockA}>
          {active.length === 0 ? (
            <p>{ko.demo.card.none}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {active.map((m) => {
                const src = recordById.get(m.source_record_ids[0]);
                return (
                  <li key={m.id}>
                    <p className="font-semibold">
                      · {m.drug_name_raw} {m.dose_per_time}
                      {m.dose_unit} 1일{m.times_per_day}회
                    </p>
                    {src && <p className="text-primary">[{ko.demo.card.docLabel(src.occurred_on.slice(5), src.institution_name)}]</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="rounded bg-muted p-2 text-muted-foreground">{ko.demo.card.registeredOnly}</p>
        </Section>
        <Section id="card-b" title={ko.demo.card.blockB}>
          {records.length === 0 ? (
            <p>{ko.demo.card.none}</p>
          ) : (
            <ul>
              {records.slice(0, 10).map((r) => (
                <li key={r.id}>
                  · {r.occurred_on} {r.institution_name} {r.title}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section id="card-c" title={ko.demo.card.blockC}>
          <p>{ko.demo.card.none}</p>
        </Section>
        <Section id="card-d" title={ko.demo.card.blockD}>
          {reports.length === 0 ? (
            <p>{ko.demo.card.none}</p>
          ) : (
            <ul>
              {reports.map((r) => (
                <li key={r.id}>
                  · {r.content} <span className="text-accent-foreground">[{ko.demo.card.selfReportLabel(r.reported_at.slice(5, 10))}]</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section id="card-e" title={ko.demo.card.blockE}>
          {notes.length === 0 ? (
            <p>{ko.demo.card.none}</p>
          ) : (
            <ul>
              {notes.map((s) => (
                <li key={s.id}>
                  · {s.body_part} {ko.demo.symptoms.severityValue(s.severity)} {s.note}{" "}
                  <span className="text-accent-foreground">[{ko.demo.card.symptomLabel}]</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <p className="border-t pt-3 font-semibold">{ko.demo.card.disclaimer}</p>
      </article>
      <div className="grid grid-cols-2 gap-3">
        <SoonButton label={ko.demo.card.pdf} />
        {selected.can_edit ? (
          <Button asChild>
            <Link href="/card/share">{ko.demo.card.share}</Link>
          </Button>
        ) : (
          <Button disabled>{ko.demo.card.share}</Button>
        )}
      </div>
    </>
  );
}

export function ShareScreen({ selected }: { selected: AccessibleProfile }) {
  return (
    <>
      <PageTitle title={ko.demo.share.title} back="/card" />
      <p role="note" className="rounded-lg bg-warning p-4 font-semibold text-warning-foreground">
        {ko.demo.share.bearer}
      </p>
      <ViewOnlyHint canEdit={selected.can_edit} />
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
          <dt className="text-muted-foreground">{ko.demo.share.ttl}</dt>
          <dd>{ko.demo.share.ttlValue}</dd>
          <dt className="text-muted-foreground">{ko.demo.share.pin}</dt>
          <dd>—</dd>
        </dl>
      </Card>
      <SoonButton label={ko.demo.share.create} variant="default" />
      <Section id="share-issued" title={ko.demo.share.issued}>
        <Empty>{ko.demo.share.noLinks}</Empty>
      </Section>
    </>
  );
}
