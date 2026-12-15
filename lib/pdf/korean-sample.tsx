// [S3-0 스파이크] 한글 PDF 견본(PRD 9.2 S-06, Q-03). 본 PDF 출력은 S3-2에서 만든다.
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { ko } from "@/lib/copy/ko";
import { KOREAN_FONT_FAMILY, registerKoreanFonts } from "./fonts";

/** 한글 음절 전체(가~힣, 11,172자). */
export const HANGUL_SYLLABLE_FIRST = 0xac00;
export const HANGUL_SYLLABLE_LAST = 0xd7a3;

export function allHangulSyllables(): string {
  let out = "";
  for (let cp = HANGUL_SYLLABLE_FIRST; cp <= HANGUL_SYLLABLE_LAST; cp += 1) out += String.fromCodePoint(cp);
  return out;
}

const ROW = 32;

const styles = StyleSheet.create({
  page: { fontFamily: KOREAN_FONT_FAMILY, fontSize: 12, padding: 36 },
  title: { fontSize: 20, fontWeight: 700, marginBottom: 4 },
  subtitle: { fontSize: 11, color: "#555555", marginBottom: 16 },
  line: { marginBottom: 8 },
  sectionTitle: { fontSize: 14, fontWeight: 700, marginBottom: 8 },
  syllableRow: { fontSize: 13, lineHeight: 1.4 },
});

function SampleDocument({ withAllSyllables }: { withAllSyllables: boolean }) {
  const copy = ko.pdfSpike;
  const syllables = allHangulSyllables();
  const rows: string[] = [];
  if (withAllSyllables) for (let i = 0; i < syllables.length; i += ROW) rows.push(syllables.slice(i, i + ROW));
  return (
    <Document title={copy.title} language="ko">
      <Page size="A4" style={styles.page}>
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.subtitle}>{copy.subtitle}</Text>
        <View>
          {copy.lines.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}
        </View>
      </Page>
      {withAllSyllables ? (
        <Page size="A4" style={styles.page} wrap>
          <Text style={styles.sectionTitle}>{copy.allSyllablesTitle}</Text>
          {rows.map((row) => (
            <Text key={row} style={styles.syllableRow}>
              {row}
            </Text>
          ))}
        </Page>
      ) : null}
    </Document>
  );
}

/** 견본 PDF를 서버에서 만든다(renderToBuffer). 첫 쪽은 카드 견본, withAllSyllables면 뒤에 음절 전체 표. */
export async function renderKoreanSamplePdf(options: { withAllSyllables?: boolean } = {}): Promise<Buffer> {
  registerKoreanFonts();
  return renderToBuffer(<SampleDocument withAllSyllables={options.withAllSyllables ?? false} />);
}
