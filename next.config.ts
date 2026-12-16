import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.HEALTH_NAVI_LOCAL === "1" ? ".data/next-local" : ".next",
  // 카드 PDF(lib/pdf/fonts.ts)는 폰트 파일을 경로로 읽는다. 배포(Vercel) 함수에 폰트가 들어가도록 추적에 더한다(S3-0 이월).
  outputFileTracingIncludes: {
    "/card/pdf": ["./assets/fonts/pretendard/*.ttf"],
    "/documents/*/review": ["./eval/drugs/hira-sample.csv"],
    "/documents/*/manual": ["./eval/drugs/hira-sample.csv"],
  },
};

export default nextConfig;
