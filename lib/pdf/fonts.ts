// react-pdf 한글 폰트 등록(PRD F-04-R4, 9.2 S-06). 서버(Node)에서만 쓴다: 로컬 파일 경로는 Node에서만 읽힌다.
// 폰트: Pretendard 1.3.9 정적 TTF(SIL OFL 1.1). 출처·라이선스는 assets/fonts/pretendard/OFL.txt, docs/verification/S3-0.md.
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";

export const KOREAN_FONT_FAMILY = "Pretendard";

const FONT_DIR = join(process.cwd(), "assets", "fonts", "pretendard");

export const KOREAN_FONT_FILES = {
  regular: join(FONT_DIR, "Pretendard-Regular.ttf"),
  bold: join(FONT_DIR, "Pretendard-Bold.ttf"),
} as const;

/** 여러 번 불러도 한 번만 등록한다. */
export function registerKoreanFonts(): void {
  if (Font.getRegisteredFontFamilies().includes(KOREAN_FONT_FAMILY)) return;
  Font.register({
    family: KOREAN_FONT_FAMILY,
    fonts: [
      { src: KOREAN_FONT_FILES.regular, fontWeight: 400 },
      { src: KOREAN_FONT_FILES.bold, fontWeight: 700 },
    ],
  });
}
