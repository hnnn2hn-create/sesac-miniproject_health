import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ko } from "@/lib/copy/ko";
import "./globals.css";

export const metadata: Metadata = {
  title: ko.appName,
  description: ko.appDescription,
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
