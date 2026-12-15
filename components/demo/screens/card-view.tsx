// 요약 카드 본문(5블록). SCR-08(앱 안 미리보기)과 PUB-01(공개 화면, /s/[token])이 같이 쓴다.
// linked = false(공개 화면)면 앱 안 링크·원본 링크를 하나도 넣지 않는다(F-04-R8, AC-F04-5).
// 서버·브라우저 어느 쪽에서도 그릴 수 있게 서버 전용 모듈을 쓰지 않는다.
import Link from "next/link";
import type { CardMedication, CardRecord, PreVisitCard } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import { Section } from "../ui";

const t = ko.demo.card;

/** 출처 라벨(F-04-R3): 서류 근거(발행일·기관) 또는 환자 자가 보고(입력일). 앱 안에서는 출처 기록으로 잇는다. */
function SourceLabel({ m, linked }: { m: CardMedication; linked: boolean }) {
  if (m.source_kind === "self_report") {
    return <p className="text-accent-foreground">[{t.selfReportLabel(m.source_date)}]</p>;
  }
  const label = `[${t.docLabel(m.source_date, m.source_institution)}]`;
  return linked && m.source_record_id ? (
    <Link href={`/timeline/${encodeURIComponent(m.source_record_id)}`} className="text-primary underline" aria-label={`${label} ${t.openSource}`}>
      {label}
    </Link>
  ) : (
    <p className="text-primary">{label}</p>
  );
}

function medLine(m: CardMedication): string {
  const dose = m.is_prn ? t.prn : ko.demo.schedule.dose(m.dose_per_time, m.dose_unit, m.times_per_day);
  return `· ${m.drug_name} ${dose}`;
}

function More({ n, href, linked }: { n: number; href: string; linked: boolean }) {
  if (n <= 0) return null;
  return linked ? (
    <Link href={href} className="text-primary underline" data-testid="card-more">
      {t.more(n)}
    </Link>
  ) : (
    <p data-testid="card-more">{t.more(n)}</p>
  );
}

function RecordItems({ block, linked }: { block: { items: CardRecord[]; more: number }; linked: boolean }) {
  if (block.items.length === 0) return <p>{t.none}</p>;
  return (
    <>
      <ul className="flex flex-col gap-1">
        {block.items.map((r) => {
          const text = `· ${r.occurred_on} ${r.institution ?? ""} ${r.title || (ko.demo.timeline.recordTypes[r.record_type] ?? "")}`;
          return (
            <li key={r.record_id} data-testid="card-record">
              {linked ? (
                <Link href={`/timeline/${encodeURIComponent(r.record_id)}`} className="hover:underline">
                  {text}
                </Link>
              ) : (
                text
              )}{" "}
              <span className="text-primary">[{t.docLabel(r.occurred_on, r.institution)}]</span>
            </li>
          );
        })}
      </ul>
      <More n={block.more} href="/timeline" linked={linked} />
    </>
  );
}

/** 카드 5블록과 PRD 6.3 고정 문구(A블록 하단·카드 하단, 각 1회). AI 문장·해석 없음(F-04). */
export function CardView({ card, linked }: { card: PreVisitCard; linked: boolean }) {
  const { a, a_review, b, c, d, e } = card.blocks;
  return (
    <article className="flex flex-col gap-5 rounded-lg border-2 p-4">
      <Section id="card-a" title={t.blockA}>
        {a.items.length === 0 ? (
          <p>{t.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {a.items.map((m) => (
              <li key={m.medication_id} data-testid="card-med">
                <p className="font-semibold">{medLine(m)}</p>
                <SourceLabel m={m} linked={linked} />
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
                <SourceLabel m={m} linked={linked} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section id="card-b" title={t.blockB}>
        <RecordItems block={b} linked={linked} />
      </Section>
      <Section id="card-c" title={t.blockC}>
        <RecordItems block={c} linked={linked} />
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
        <More n={d.more} href="/self-reports" linked={linked} />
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
        <More n={e.more} href="/symptoms" linked={linked} />
      </Section>
      <p className="border-t pt-3 font-semibold">{t.disclaimer}</p>
    </article>
  );
}
