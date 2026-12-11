// UI-1: 큰 글씨·고대비 테마 검사(NFR-21, PRD 12장 "화면 먼저 개발과 시연 모드").
// app/globals.css의 :root 색을 읽어 WCAG 2.x 대비를 계산한다. 본문 글자 4.5:1, 테두리·초점 3:1 이상.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("app/globals.css", "utf8");
const root = /:root\s*\{([^}]*)\}/.exec(css)![1];
const vars = Object.fromEntries([...root.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: [string, string][] = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["primary-foreground", "primary"],
  ["primary", "background"],
  ["secondary-foreground", "secondary"],
  ["muted-foreground", "background"],
  ["muted-foreground", "muted"],
  ["accent-foreground", "accent"],
  ["destructive-foreground", "destructive"],
  ["destructive", "background"],
  ["warning-foreground", "warning"],
  ["sidebar-foreground", "sidebar"],
  ["sidebar-primary-foreground", "sidebar-primary"],
  ["sidebar-accent-foreground", "sidebar-accent"],
];
const UI_PAIRS: [string, string][] = [
  ["border", "background"],
  ["input", "background"],
  ["ring", "background"],
];

describe("UI-1 큰 글씨·고대비 테마", () => {
  it("계산식이 알려진 값과 맞다(검정/흰색 21:1)", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  it.each(TEXT_PAIRS)("글자 %s / 배경 %s 대비 4.5:1 이상(WCAG AA)", (fg, bg) => {
    expect(vars[fg], `--${fg}`).toBeDefined();
    expect(vars[bg], `--${bg}`).toBeDefined();
    expect(contrast(vars[fg], vars[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)("UI 요소 %s / %s 대비 3:1 이상", (fg, bg) => {
    expect(contrast(vars[fg], vars[bg])).toBeGreaterThanOrEqual(3);
  });

  it("루트 글자 크기 18px(본문 text-base = 18px)", () => {
    expect(root).toMatch(/font-size:\s*18px;/);
  });

  it("버튼의 모든 크기가 48px 이상(h-11 = 49.5px 이상)", () => {
    const button = readFileSync("components/ui/button.tsx", "utf8");
    const sizeBlock = /size: \{([\s\S]*?)\n\s{6}\},/.exec(button)![1];
    const heights = [...sizeBlock.matchAll(/\b(?:h|size)-(\d+(?:\.\d+)?)\b/g)].map((m) => Number(m[1]));
    expect(heights.length).toBeGreaterThanOrEqual(8);
    for (const h of heights) expect(h * 0.25 * 18).toBeGreaterThanOrEqual(48);
  });
});
