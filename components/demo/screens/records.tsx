// [MVP 전용 — 0b B-0에서 삭제] SCR-06 타임라인, SCR-07 기록 상세, SCR-08 요약 카드(WF-3, S3-1 결정적 집계), SCR-09 공유 관리(WF-4).
import Link from "next/link";
import { OriginalPageLinks } from "@/components/demo/page-overlay";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { CardMedication, CardRecord, PreVisitCard } from "@/lib/card/aggregate";
import type { AccessibleProfile, HealthDocument, HealthRecord, RecordDetail } from "@/lib/data/types";
import { DEPARTMENT_TABLE_STATUS } from "@/lib/records/departments";
import {
  type DepartmentOption,
  departmentLabel,
  EMPTY_FILTER,
  isAssignableDepartment,
  type TimelineFilter,
  type TimelineGroup,
  timelineQuery,
  UNCLASSIFIED,
} from "@/lib/records/timeline";
import { Card, Empty, Notice, PageTitle, Section, SoonButton, ViewOnlyHint } from "../ui";

function deptOf(r: HealthRecord): string {
  return departmentLabel(r.department_code) ?? r.department_raw ?? ko.demo.timeline.unknownDept;
}

type AssignAction = (formData: FormData) => Promise<void>;

const indent = (o: DepartmentOption) => (o.level === 2 ? `　└ ${o.name}` : o.name);

/** 미분류 기록의 진료과 정하기(DEP-5, can_edit). 자바스크립트 없이 동작하는 폼. */
function AssignDepartment({ record, options, action, back }: { record: HealthRecord; options: DepartmentOption[]; action: AssignAction; back: string }) {
  const t = ko.demo.timeline;
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-2" data-testid="assign-department">
      <input type="hidden" name="recordId" value={record.id} />
      <input type="hidden" name="back" value={back} />
      <label className="sr-only" htmlFor={`assign-${record.id}`}>
        {t.assign}
      </label>
      <select id={`assign-${record.id}`} name="department" required defaultValue="" className="h-10 rounded-md border bg-background px-2">
        <option value="" disabled>
          {t.assignPlaceholder}
        </option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {indent(o)}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm">
        {t.assign}
      </Button>
    </form>
  );
}

function Badge({ children }: { children: string }) {
  return (
    <span className="ml-2 rounded bg-warning px-2 py-0.5 text-sm font-semibold text-warning-foreground" data-testid="unconfirmed-badge">
      {children}
    </span>
  );
}

/** 진료과·기관·기간 필터(F-03-R1). GET 폼이라 조건이 주소에 남는다. */
function TimelineFilters({ filter, departments, institutions }: { filter: TimelineFilter; departments: DepartmentOption[]; institutions: string[] }) {
  const t = ko.demo.timeline;
  const field = "h-10 rounded-md border bg-background px-2";
  return (
    <form method="get" action="/timeline" aria-label={t.filters} className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">{t.dept}</span>
          <select name="dept" defaultValue={filter.dept ?? ""} className={field}>
            <option value="">{t.all}</option>
            <option value={UNCLASSIFIED}>{t.unclassified}</option>
            {departments.map((o) => (
              <option key={o.code} value={o.code}>
                {indent(o)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">{t.institution}</span>
          <select name="inst" defaultValue={filter.institution ?? ""} className={field}>
            <option value="">{t.allInstitutions}</option>
            {institutions.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">{t.from}</span>
          <input type="date" name="from" defaultValue={filter.from ?? ""} className={field} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">{t.to}</span>
          <input type="date" name="to" defaultValue={filter.to ?? ""} className={field} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit">{t.apply}</Button>
        <Button asChild variant="outline">
          <Link href="/timeline">{t.reset}</Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t.deptTableNote(DEPARTMENT_TABLE_STATUS)}</p>
    </form>
  );
}

function PendingItem({ doc }: { doc: HealthDocument }) {
  const t = ko.demo.timeline;
  const manual = doc.status !== "needs_review";
  const href = `/documents/${encodeURIComponent(doc.id)}/${manual ? "manual" : "review"}`;
  return (
    <Link href={href} className="block rounded-lg border border-dashed p-4 hover:bg-muted" data-testid="timeline-pending">
      <span className="block font-semibold">
        {t.pendingDoc}
        <Badge>{t.unconfirmed}</Badge>
      </span>
      <span className="block">{[doc.institution_name, ko.demo.upload.types[doc.document_type]].filter(Boolean).join(" · ")}</span>
      <span className="block text-muted-foreground">
        {t.pendingStatus[doc.status] ?? ""} · {manual ? t.openManual : t.openReview}
      </span>
    </Link>
  );
}

export function TimelineScreen({
  selected,
  groups,
  filter = EMPTY_FILTER,
  departments,
  institutions,
  total,
  notice = null,
  assign,
}: {
  selected: AccessibleProfile;
  groups: TimelineGroup[];
  filter?: TimelineFilter;
  departments: DepartmentOption[];
  institutions: string[];
  /** 필터 전 항목 수(빈 화면 문구를 고르는 데 쓴다). */
  total: number;
  notice?: string | null;
  /** 진료과 지정 동작. can_edit이 아니면 넘기지 않는다. */
  assign?: AssignAction;
}) {
  const t = ko.demo.timeline;
  const back = `/timeline${timelineQuery(filter)}`;
  // 지정은 사용 중인 코드만(사용 중지 코드는 필터에는 남고 지정 목록에서는 빠진다, DEP-6).
  const assignable = departments.filter((o) => isAssignableDepartment(o.code));
  return (
    <>
      <PageTitle title={`${t.title} · ${selected.profile.display_name}`} />
      <Notice message={notice} />
      <TimelineFilters filter={filter} departments={departments} institutions={institutions} />
      <ViewOnlyHint canEdit={selected.can_edit} />
      {groups.length === 0 ? (
        <Empty>{total === 0 ? t.empty : t.emptyFiltered}</Empty>
      ) : (
        <ol className="flex flex-col gap-4" data-testid="timeline">
          {groups.map((g) => (
            <li key={g.date ?? "unknown"} className="flex flex-col gap-2">
              <h2 className="font-semibold text-muted-foreground">{g.date ?? t.unknownDate}</h2>
              <ul className="flex flex-col gap-2">
                {g.entries.map((e) =>
                  e.kind === "pending" ? (
                    <li key={`d-${e.document.id}`}>
                      <PendingItem doc={e.document} />
                    </li>
                  ) : (
                    <li key={e.record.id} className="rounded-lg border p-4" data-testid="timeline-record" data-record-id={e.record.id}>
                      <Link href={`/timeline/${encodeURIComponent(e.record.id)}`} className="block hover:underline">
                        <span className="block font-semibold">
                          {e.record.title || (t.recordTypes[e.record.record_type] ?? "")}
                          {!e.record.user_confirmed && <Badge>{t.unconfirmed}</Badge>}
                        </span>
                        <span className="block">
                          {e.record.institution_name} · {deptOf(e.record)}
                        </span>
                      </Link>
                      {!e.record.user_confirmed && <p className="text-sm text-muted-foreground">{t.unconfirmedRecordHint}</p>}
                      {!e.record.department_code && assign && selected.can_edit && (
                        <AssignDepartment record={e.record} options={assignable} action={assign} back={back} />
                      )}
                    </li>
                  ),
                )}
              </ul>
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
  const { record, document, medications, pages } = detail;
  const rows: [string, string][] = [
    [ko.demo.record.date, record.occurred_on],
    [ko.demo.record.institution, record.institution_name],
    [ko.demo.record.department, deptOf(record)],
  ];
  return (
    <>
      <PageTitle title={record.title} back="/timeline" />
      {!record.user_confirmed && (
        <p className="rounded-lg bg-warning p-3 text-warning-foreground">
          {ko.demo.timeline.unconfirmed} · {ko.demo.timeline.unconfirmedRecordHint}
        </p>
      )}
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
      <Section id="record-original" title={ko.demo.record.original}>
        <OriginalPageLinks pages={pages} />
      </Section>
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

/** 출처 라벨(F-04-R3): 서류 근거(발행일·기관) 또는 환자 자가 보고(입력일). 서류 근거는 앱 안 출처 기록으로 잇는다. */
function SourceLabel({ m }: { m: CardMedication }) {
  if (m.source_kind === "self_report") {
    return <p className="text-accent-foreground">[{ko.demo.card.selfReportLabel(m.source_date)}]</p>;
  }
  const label = `[${ko.demo.card.docLabel(m.source_date, m.source_institution)}]`;
  return m.source_record_id ? (
    <Link href={`/timeline/${encodeURIComponent(m.source_record_id)}`} className="text-primary underline" aria-label={`${label} ${ko.demo.card.openSource}`}>
      {label}
    </Link>
  ) : (
    <p className="text-primary">{label}</p>
  );
}

function medLine(m: CardMedication): string {
  const dose = m.is_prn ? ko.demo.card.prn : ko.demo.schedule.dose(m.dose_per_time, m.dose_unit, m.times_per_day);
  return `· ${m.drug_name} ${dose}`;
}

function More({ n, href }: { n: number; href: string }) {
  if (n <= 0) return null;
  return (
    <Link href={href} className="text-primary underline" data-testid="card-more">
      {ko.demo.card.more(n)}
    </Link>
  );
}

function RecordItems({ block, empty }: { block: { items: CardRecord[]; more: number }; empty: string }) {
  if (block.items.length === 0) return <p>{empty}</p>;
  return (
    <>
      <ul className="flex flex-col gap-1">
        {block.items.map((r) => (
          <li key={r.record_id} data-testid="card-record">
            <Link href={`/timeline/${encodeURIComponent(r.record_id)}`} className="hover:underline">
              · {r.occurred_on} {r.institution ?? ""} {r.title || (ko.demo.timeline.recordTypes[r.record_type] ?? "")}
            </Link>{" "}
            <span className="text-primary">[{ko.demo.card.docLabel(r.occurred_on, r.institution)}]</span>
          </li>
        ))}
      </ul>
      <More n={block.more} href="/timeline" />
    </>
  );
}

type CardProps = {
  selected: AccessibleProfile;
  today: string;
  /** 결정적 집계 결과(lib/card/aggregate.ts, F-04). */
  card: PreVisitCard;
};

/**
 * SCR-08 진료 전 요약 카드. 확정 기록·카드 포함 항목만, AI 문장·해석 없음(F-04).
 * 블록 순서와 고정 문구 위치는 WF-3·PRD 6.3을 따른다. PDF·공유는 S3-2.
 */
export function SummaryCardScreen({ selected, today, card }: CardProps) {
  const p = selected.profile;
  const { a, a_review, b, c, d, e } = card.blocks;
  const t = ko.demo.card;
  return (
    <>
      <PageTitle title={`${t.title} · ${p.display_name} · ${t.age(ageOn(p.birth_date, today))}`} back="/home" />
      <p className="text-muted-foreground" data-testid="card-as-of">
        {t.asOf(card.as_of)}
      </p>
      <article className="flex flex-col gap-5 rounded-lg border-2 p-4">
        <Section id="card-a" title={t.blockA}>
          {a.items.length === 0 ? (
            <p>{t.none}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {a.items.map((m) => (
                <li key={m.medication_id} data-testid="card-med">
                  <p className="font-semibold">{medLine(m)}</p>
                  <SourceLabel m={m} />
                </li>
              ))}
            </ul>
          )}
          <p className="rounded bg-muted p-2 text-muted-foreground">{t.registeredOnly}</p>
        </Section>
        {a_review.items.length > 0 && (
          <Section id="card-a-review" title={t.review}>
            <ul className="flex flex-col gap-2">
              {a_review.items.map((m) => (
                <li key={m.medication_id} data-testid="card-review-med">
                  <p>
                    {medLine(m)} · {t.reviewReason[m.reason]}
                    {m.ended_on ? ` (${t.endedOn(m.ended_on)})` : ""}
                  </p>
                  <SourceLabel m={m} />
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section id="card-b" title={t.blockB}>
          <RecordItems block={b} empty={t.none} />
        </Section>
        <Section id="card-c" title={t.blockC}>
          <RecordItems block={c} empty={t.none} />
        </Section>
        <Section id="card-d" title={t.blockD}>
          {d.items.length === 0 ? (
            <p>{t.none}</p>
          ) : (
            <ul>
              {d.items.map((r) => (
                <li key={r.self_report_id}>
                  · {ko.demo.selfReports.categories[r.category]}: {r.content}{" "}
                  <span className="text-accent-foreground">[{t.selfReportLabel(r.reported_on)}]</span>
                </li>
              ))}
            </ul>
          )}
          <More n={d.more} href="/self-reports" />
        </Section>
        <Section id="card-e" title={t.blockE}>
          {e.items.length === 0 ? (
            <p>{t.none}</p>
          ) : (
            <ul>
              {e.items.map((s) => (
                <li key={s.symptom_id}>
                  · {s.body_part} {ko.demo.symptoms.severityValue(s.severity)} {s.started_on}~ {s.note}{" "}
                  <span className="text-accent-foreground">[{t.symptomLabel}]</span>
                </li>
              ))}
            </ul>
          )}
          <More n={e.more} href="/symptoms" />
        </Section>
        <p className="border-t pt-3 font-semibold">{t.disclaimer}</p>
      </article>
      <div className="grid grid-cols-2 gap-3">
        <SoonButton label={t.pdf} />
        {selected.can_edit ? (
          <Button asChild>
            <Link href="/card/share">{t.share}</Link>
          </Button>
        ) : (
          <Button disabled>{t.share}</Button>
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
