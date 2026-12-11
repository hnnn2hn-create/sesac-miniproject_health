import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ko } from "@/lib/copy/ko";
import "./globals.css";

export const metadata: Metadata = {
  title: ko.appName,
  description: ko.appDescription,
};

export const viewport: Viewport = {
  themeColor: "#0f5c4d",
};

// 글꼴은 기기 한글 글꼴만 쓴다(외부 글꼴 내려받기 없음). 큰 글씨·고대비 테마는 globals.css(NFR-21).
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-dvh bg-background text-foreground antialiased">{children}</body>
    </html>
  );
}
