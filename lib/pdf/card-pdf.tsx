// 진료 전 요약 카드 PDF(PRD F-04-R4·R13·R15, AC-F04-9·17). 서버에서 renderToBuffer로 만든다(S3-0 S-06 한글 폰트).
// A4 1페이지 목표. A블록(복용약)은 생략하지 않으며, 많으면 글자를 줄이고 그래도 넘치면 다음 쪽으로 이어진다.
// 출처는 글자 라벨만 넣는다(원본 링크 없음, F-04-R8).
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { CardMedication, CardRecord, PreVisitCard } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import type { ShareSubject } from "@/lib/share/link";
import { KOREAN_FONT_FAMILY, registerKoreanFonts } from "./fonts";

/** A블록 약이 이보다 많으면 글자를 줄인다(F-04-R15). */
const SMALL_TEXT_FROM = 12;

export type CardPdfInput = PreVisitCard & { subject: Omit<ShareSubject, "age"> & { age?: number }; generated_at?: string };

function stylesFor(small: boolean) {
  const base = small ? 8.5 : 10;
  return StyleSheet.create({
    page: { fontFamily: KOREAN_FONT_FAMILY, fontSize: base, paddingVertical: 28, paddingHorizontal: 32, lineHeight: 1.35 },
    title: { fontSize: base + 6, fontWeight: 700 },
    meta: { color: "#444444", marginTop: 2 },
    block: { marginTop: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: "#bbbbbb" },
    blockTitle: { fontSize: base + 2, fontWeight: 700, marginBottom: 3 },
    item: { marginBottom: 2 },
    label: { color: "#1d4ed8" },
    selfLabel: { color: "#7c2d12" },
    fixed: { marginTop: 4, padding: 4, backgroundColor: "#f1f1f1" },
    disclaimer: { marginTop: 10, paddingTop: 6, borderTopWidth: 1, borderTopColor: "#bbbbbb", fontWeight: 700 },
    footer: { marginTop: 6, color: "#666666", fontSize: base - 1 },
  });
}

type Styles = ReturnType<typeof stylesFor>;
const t = ko.demo.card;

function medLine(m: CardMedication): string {
  const dose = m.is_prn ? t.prn : ko.demo.schedule.dose(m.dose_per_time, m.dose_unit, m.times_per_day);
  return `· ${m.drug_name} ${dose}`;
}

function MedLabel({ m, s }: { m: CardMedication; s: Styles }) {
  return m.source_kind === "self_report" ? (
    <Text style={s.selfLabel}> [{t.selfReportLabel(m.source_date)}]</Text>
  ) : (
    <Text style={s.label}> [{t.docLabel(m.source_date, m.source_institution)}]</Text>
  );
}

function Records({ block, s }: { block: { items: CardRecord[]; more: number }; s: Styles }) {
  if (block.items.length === 0) return <Text>{t.none}</Text>;
  return (
    <View>
      {block.items.map((r) => (
        <Text key={r.record_id} style={s.item}>
          · {r.occurred_on} {r.institution ?? ""} {r.title || (ko.demo.timeline.recordTypes[r.record_type] ?? "")}
          <Text style={s.label}> [{t.docLabel(r.occurred_on, r.institution)}]</Text>
        </Text>
      ))}
      {block.more > 0 && <Text>{t.more(block.more)}</Text>}
    </View>
  );
}

function CardDocument({ card }: { card: CardPdfInput }) {
  const { a, a_review, b, c, d, e } = card.blocks;
  const s = stylesFor(a.items.length > SMALL_TEXT_FROM);
  return (
    <Document title={t.title} language="ko">
      <Page size="A4" style={s.page} wrap>
        <Text style={s.title}>
          {[t.title, card.subject.display_name, card.subject.age === undefined ? null : t.age(card.subject.age)].filter(Boolean).join(" · ")}
        </Text>
        <Text style={s.meta}>{t.asOf(card.as_of)}</Text>
        {card.generated_at && <Text style={s.meta}>{t.generatedAt(card.generated_at)}</Text>}

        <View style={s.block}>
          <Text style={s.blockTitle}>{t.blockA}</Text>
          {a.items.length === 0 ? (
            <Text>{t.none}</Text>
          ) : (
            a.items.map((m) => (
              <Text key={m.medication_id} style={s.item}>
                {medLine(m)}
                <MedLabel m={m} s={s} />
              </Text>
            ))
          )}
          <Text style={s.fixed}>{t.registeredOnly}</Text>
        </View>

        {a_review.items.length > 0 && (
          <View style={s.block}>
            <Text style={s.blockTitle}>{t.review}</Text>
            {a_review.items.map((m) => (
              <Text key={m.medication_id} style={s.item}>
                {medLine(m)} · {t.reviewReason[m.reason]}
                {m.ended_on ? ` (${t.endedOn(m.ended_on)})` : ""}
                <MedLabel m={m} s={s} />
              </Text>
            ))}
          </View>
        )}

        <View style={s.block}>
          <Text style={s.blockTitle}>{t.blockB}</Text>
          <Records block={b} s={s} />
        </View>
        <View style={s.block}>
          <Text style={s.blockTitle}>{t.blockC}</Text>
          <Records block={c} s={s} />
        </View>
        <View style={s.block}>
          <Text style={s.blockTitle}>{t.blockD}</Text>
          {d.items.length === 0 ? (
            <Text>{t.none}</Text>
          ) : (
            d.items.map((r) => (
              <Text key={r.self_report_id} style={s.item}>
                · {ko.demo.selfReports.categories[r.category]}: {r.content}
                <Text style={s.selfLabel}> [{t.selfReportLabel(r.reported_on)}]</Text>
              </Text>
            ))
          )}
          {d.more > 0 && <Text>{t.more(d.more)}</Text>}
        </View>
        <View style={s.block}>
          <Text style={s.blockTitle}>{t.blockE}</Text>
          {e.items.length === 0 ? (
            <Text>{t.none}</Text>
          ) : (
            e.items.map((x) => (
              <Text key={x.symptom_id} style={s.item}>
                · {x.body_part} {ko.demo.symptoms.severityValue(x.severity)} {x.started_on}~ {x.note}
                <Text style={s.selfLabel}> [{t.symptomLabel}]</Text>
              </Text>
            ))
          )}
          {e.more > 0 && <Text>{t.more(e.more)}</Text>}
        </View>

        <Text style={s.disclaimer}>{t.disclaimer}</Text>
        <Text style={s.footer}>{t.madeWith}</Text>
      </Page>
    </Document>
  );
}

/** 카드 PDF를 만든다(서버 전용). */
export async function renderCardPdf(card: CardPdfInput): Promise<Buffer> {
  registerKoreanFonts();
  return renderToBuffer(<CardDocument card={card} />);
}
