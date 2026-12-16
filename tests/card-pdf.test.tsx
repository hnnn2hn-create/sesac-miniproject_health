// S3-2 카드 PDF(F-04-R4·R13·R15, AC-F04-9·17)와 S3-0 이월(한글 폰트 글리프, 띄어쓰기 없는 긴 한글 줄바꿈).
import { violations } from "@/lib/copy/banned-phrases";
import { Font } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { buildCard, type CardInput } from "@/lib/card/aggregate";
import type { HealthRecord, Medication } from "@/lib/data/types";
import { KOREAN_FONT_FAMILY, koreanHyphenation, registerKoreanFonts } from "@/lib/pdf/fonts";
import { renderCardPdf } from "@/lib/pdf/card-pdf";
import { extractPdfText, pdfTextBoxes, rasterizePdfPage } from "@/lib/pdf/inspect";

const AS_OF = new Date("2026-12-11T03:00:00Z");
const A_FIXED = "앱에 등록된 약만 표시됩니다. 처방전 없이 드시는 약은 따로 확인하세요";
const DISCLAIMER = "이 카드는 사용자가 확인한 서류 내용과 자가 보고를 정리한 것으로, 의학적 판단을 제공하지 않습니다";
const P = "p1";
const noSpace = (s: string) => s.replace(/\s/g, "");
const count = (s: string, sub: string) => s.split(sub).length - 1;
const subject = { display_name: "가상환자", age: 73 };

const rec = (id: string, occurred_on: string, extra: Partial<HealthRecord> = {}): HealthRecord => ({
  id, profile_id: P, record_type: "prescription", occurred_on, institution_name: "가상의원", title: "처방", department_code: "IM",
  department_raw: "내과", department_source: "document", user_confirmed: true, source_document_id: "doc-1", ...extra,
});
const med = (id: string, extra: Partial<Medication> = {}): Medication => ({
  id, profile_id: P, source_record_ids: ["r00"], source_kind: "document", drug_name_raw: `가상정${id}`, dose_per_time: 1, dose_unit: "정",
  times_per_day: 2, total_days: 90, instructions_raw: "식후", is_prn: false, course_start: "2026-11-01", expected_end_date: "2027-01-29",
  status: "active", status_confirmed_at: "2026-12-01T09:00:00+09:00", ...extra,
});

function pdfOf(input: CardInput) {
  return renderCardPdf({ ...buildCard(input, AS_OF), generated_at: "2026-12-11T12:00:00+09:00", subject });
}

/** 한글 음절 전체(가~힣, 11,172자). */
function allHangulSyllables(): string {
  let out = "";
  for (let cp = 0xac00; cp <= 0xd7a3; cp += 1) out += String.fromCodePoint(cp);
  return out;
}

describe("S3-2 카드 PDF", () => {
  it("S-06 등록한 한글 폰트(보통·굵게)에 한글 음절 11,172자의 글리프가 모두 있다", async () => {
    registerKoreanFonts();
    const syllables = allHangulSyllables();
    expect(syllables).toHaveLength(11172);
    for (const fontWeight of [400, 700]) {
      const source = Font.getFont({ fontFamily: KOREAN_FONT_FAMILY, fontWeight });
      await source.load();
      expect(source.data?.familyName).toBe("Pretendard");
      expect([...syllables].filter((ch) => !source.data?.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0))).toEqual([]);
    }
  });

  it("F-04-R4 서버 renderToBuffer PDF에 Pretendard가 들어가고 기본 폰트(Helvetica)는 쓰지 않으며, 그리면 글자 잉크가 나온다", async () => {
    const pdf = await pdfOf({ records: [rec("r00", "2026-11-01")], medications: [med("m1")], selfReports: [], symptoms: [] });
    const raw = pdf.toString("latin1");
    expect(raw.startsWith("%PDF-")).toBe(true);
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Pretendard-Regular/);
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Pretendard-Bold/);
    expect(raw).not.toMatch(/Helvetica/);
    expect((await rasterizePdfPage(pdf, 1)).darkPixels).toBeGreaterThan(5000);
  }, 60_000);

  it("AC-F04-9 PDF에 F-04-R13 고정 문구와 면책 문구가 원문 그대로 각 1회, 직접 등록 약에는 \"환자 자가 보고\" 라벨", async () => {
    const pdf = await pdfOf({
      records: [rec("r00", "2026-11-01")],
      medications: [med("m1"), med("self", { source_kind: "self_report", source_record_ids: [], include_in_card: true, status_confirmed_at: "2026-12-03T09:00:00+09:00" })],
      selfReports: [],
      symptoms: [],
    });
    const text = noSpace((await extractPdfText(pdf)).join(""));
    expect(violations("card-pdf", text)).toEqual([]);
    expect(count(text, noSpace(A_FIXED))).toBe(1);
    expect(count(text, noSpace(DISCLAIMER))).toBe(1);
    expect(text).toContain(noSpace("가상정self"));
    expect(text).toContain(noSpace("[환자 자가 보고(2026-12-03)]"));
    expect(text).toContain(noSpace("[서류 근거(2026-11-01·가상의원)]"));
    expect(text).toContain(noSpace("진료 전 요약 · 가상환자 · 73세"));
  });

  it("AC-F04-17 복용약 25개·진료 기록 30건: A블록에 25개 모두, B블록은 10건과 \"외 20건\"(페이지 수 기록)", async () => {
    const input: CardInput = { records: [], medications: [], selfReports: [], symptoms: [] };
    for (let i = 0; i < 30; i += 1) input.records.push(rec(`r${String(i).padStart(2, "0")}`, `2026-11-${String(i + 1).padStart(2, "0")}`));
    for (let i = 0; i < 25; i += 1) input.medications.push(med(`m${String(i).padStart(2, "0")}`, { source_record_ids: [`r${String(i).padStart(2, "0")}`] }));
    const pdf = await pdfOf(input);
    const pages = await extractPdfText(pdf);
    const text = noSpace(pages.join(""));
    for (let i = 0; i < 25; i += 1) expect(text).toContain(`가상정m${String(i).padStart(2, "0")}`);
    expect(count(text, "·2026-11-")).toBeGreaterThanOrEqual(10);
    expect(text).toContain(noSpace("외 20건(앱에서 보기)"));
    expect(text).not.toContain("2026-11-20가상의원처방"); // 11월 21일 이전 기록(11번째부터)은 빠진다
    console.info(`AC-F04-17 card pdf pages=${pages.length}`);
    expect(pages.length).toBeLessThanOrEqual(2);
  });

  it("S3-0 이월: 띄어쓰기 없는 긴 한글 낱말도 쪽 안에서 줄바꿈되고(하이픈 없음) 글자는 빠지지 않는다", async () => {
    const long = "가나다라마바사아자차카타파하".repeat(12);
    expect(koreanHyphenation("가나다", (w) => [w])).toEqual([{ string: "가", hyphen: null }, { string: "나", hyphen: null }, { string: "다", hyphen: null }]);
    expect(koreanHyphenation("amoxicillin", (w) => [w])).toEqual(["amoxicillin"]);
    const pdf = await pdfOf({
      records: [],
      medications: [],
      selfReports: [],
      symptoms: [{ id: "s1", profile_id: P, body_part: "머리", severity: 3, started_on: "2026-12-10", note: long, include_in_card: true }],
    });
    const [page] = await pdfTextBoxes(pdf);
    for (const box of page.boxes) expect(box.x + box.width).toBeLessThanOrEqual(page.pageWidth - 20);
    const text = noSpace((await extractPdfText(pdf)).join(""));
    expect(text).toContain(long);
    expect(text).not.toMatch(/[가-힣]-[가-힣]/);
  });
});
