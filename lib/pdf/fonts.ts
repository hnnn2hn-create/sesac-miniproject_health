// react-pdf 한글 폰트 등록(PRD F-04-R4, 9.2 S-06). 서버(Node)에서만 쓴다: 로컬 파일 경로는 Node에서만 읽힌다.
// 폰트: Pretendard 1.3.9 정적 TTF(SIL OFL 1.1). 출처·라이선스는 assets/fonts/pretendard/OFL.txt, docs/verification/S3-0.md.
// 배포(Vercel) 함수에 폰트 파일이 들어가도록 next.config.ts의 outputFileTracingIncludes에 경로를 적어 두었다.
import { join } from "node:path";
import { Font } from "@react-pdf/renderer";

export const KOREAN_FONT_FAMILY = "Pretendard";

const FONT_DIR = join(process.cwd(), "assets", "fonts", "pretendard");

export const KOREAN_FONT_FILES = {
  regular: join(FONT_DIR, "Pretendard-Regular.ttf"),
  bold: join(FONT_DIR, "Pretendard-Bold.ttf"),
} as const;

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/;

/**
 * 줄바꿈 지점(S3-0 이월). react-pdf는 한글을 영어 하이픈 규칙으로 나눠 띄어쓰기 없는 긴 한글 낱말이 칸을 넘친다.
 * 한글이 든 낱말은 글자마다 끊을 수 있게 하고, 끊을 때 하이픈을 붙이지 않는다. 그 밖의 낱말은 기본 규칙을 쓴다.
 */
export function koreanHyphenation(word: string, fallback: (word: string) => string[]) {
  if (!HANGUL.test(word)) return fallback(word);
  return Array.from(word, (string) => ({ string, hyphen: null }));
}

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
  Font.registerHyphenationCallback(koreanHyphenation);
}
