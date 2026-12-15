// `npm run spike:pdf`: [S3-0 스파이크] 한글 PDF 견본을 .data/pdf-spike에 만든다(PRD 9.2 S-06).
// - korean-sample.pdf: 1쪽 카드 견본 + 뒤쪽 한글 음절 11,172자 전체
// - page-1.png, page-2.png: pdf.js로 다시 그린 그림(눈으로 확인용)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractPdfText, rasterizePdfPage } from "@/lib/pdf/inspect";
import { allHangulSyllables, renderKoreanSamplePdf } from "@/lib/pdf/korean-sample";

const OUT_DIR = join(process.cwd(), ".data", "pdf-spike");

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const started = performance.now();
  const pdf = await renderKoreanSamplePdf({ withAllSyllables: true });
  const renderMs = Math.round(performance.now() - started);
  writeFileSync(join(OUT_DIR, "korean-sample.pdf"), pdf);

  const pages = await extractPdfText(pdf);
  const extracted = pages.slice(1).join("").replace(/\s/g, "");
  const expected = allHangulSyllables();
  const missing = [...expected].filter((ch) => !extracted.includes(ch)).length;

  for (const n of [1, 2]) {
    const raster = await rasterizePdfPage(pdf, n);
    writeFileSync(join(OUT_DIR, `page-${n}.png`), raster.png);
    console.log(`page-${n}.png ${raster.width}x${raster.height}, 어두운 픽셀 ${raster.darkPixels}`);
  }
  console.log(`PDF ${pdf.length} bytes, ${pages.length}쪽, 만드는 데 ${renderMs}ms`);
  console.log(`음절 표 글자 추출: ${expected.length}자 중 빠진 글자 ${missing}`);
  console.log(`저장: ${OUT_DIR}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
