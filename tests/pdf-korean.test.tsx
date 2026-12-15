// S3-0 한글 PDF 스파이크(PRD 9.2 S-06, Q-03, F-04-R4).
import { Font } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { ko } from "@/lib/copy/ko";
import { KOREAN_FONT_FAMILY, registerKoreanFonts } from "@/lib/pdf/fonts";
import { extractPdfText, rasterizePdfPage } from "@/lib/pdf/inspect";
import { allHangulSyllables, renderKoreanSamplePdf } from "@/lib/pdf/korean-sample";

const noSpace = (s: string) => s.replace(/\s/g, "");

describe("S3-0 한글 PDF (S-06)", () => {
  it("S-06 등록한 한글 폰트(보통·굵게)에 한글 음절 11,172자와 견본 글자의 글리프가 모두 있다", async () => {
    registerKoreanFonts();
    const syllables = allHangulSyllables();
    expect(syllables).toHaveLength(11172);
    const sampleChars = new Set(noSpace([ko.pdfSpike.title, ko.pdfSpike.subtitle, ...ko.pdfSpike.lines].join("")));
    for (const fontWeight of [400, 700]) {
      const source = Font.getFont({ fontFamily: KOREAN_FONT_FAMILY, fontWeight });
      await source.load();
      const font = source.data;
      expect(font?.familyName).toBe("Pretendard");
      const missing = [...syllables, ...sampleChars].filter((ch) => !font?.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0));
      expect(missing).toEqual([]);
    }
  });

  it("S-06 renderToBuffer로 만든 PDF에 Pretendard가 들어가고 기본 폰트(Helvetica)는 쓰지 않는다", async () => {
    const pdf = await renderKoreanSamplePdf();
    const raw = pdf.toString("latin1");
    expect(raw.startsWith("%PDF-")).toBe(true);
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Pretendard-Regular/);
    expect(raw).toMatch(/\/BaseFont \/[A-Z]{6}\+Pretendard-Bold/);
    expect(raw).toMatch(/\/FontFile2 /);
    expect(raw).not.toMatch(/Helvetica/);
  });

  it("S-06 견본 쪽의 한글을 PDF에서 그대로 다시 읽고, 그리면 글자 잉크가 나온다", async () => {
    const pdf = await renderKoreanSamplePdf();
    const [page1] = await extractPdfText(pdf);
    for (const line of [ko.pdfSpike.title, ko.pdfSpike.subtitle, ...ko.pdfSpike.lines]) {
      expect(noSpace(page1)).toContain(noSpace(line));
    }
    const raster = await rasterizePdfPage(pdf, 1);
    expect(raster.darkPixels).toBeGreaterThan(5000);
  });

  it("Q-03 한글 음절 11,172자 전체를 PDF로 만들고 빠짐없이 다시 읽는다", async () => {
    const pdf = await renderKoreanSamplePdf({ withAllSyllables: true });
    const pages = await extractPdfText(pdf);
    const table = noSpace(pages.slice(1).join(""));
    expect(table.startsWith(noSpace(ko.pdfSpike.allSyllablesTitle))).toBe(true);
    expect(table.slice(noSpace(ko.pdfSpike.allSyllablesTitle).length)).toBe(allHangulSyllables());
  }, 60_000);
});
