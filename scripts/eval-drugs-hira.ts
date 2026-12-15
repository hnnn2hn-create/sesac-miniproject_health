// 심평원 약가마스터_의약품표준코드 원본(CSV, UTF-8로 바꾼 것)에서 평가셋용 약 목록 표본을 만든다(PRD D-11).
// `npx tsx scripts/eval-drugs-hira.ts <원본.csv> [출력.csv] [개수]`
// 고르는 기준: 전문의약품, 취소일자 없음, 먹는 정·캡슐(이름에 정/캡슐), 함량이 밀리그램·마이크로그램·그램인 행.
// 품목명은 괄호·비매품 표시를 뺀 상품명, 주성분명은 상품명 첫 괄호 안, 함량은 약품규격을 mg 표기로 바꾼다.
// 표본은 품목명 해시 순으로 고정되어 같은 원본이면 늘 같은 결과가 나온다.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { splitCsvLine } from "@/lib/eval/drugs";

const [input, output = "eval/drugs/hira-sample.csv", countArg = "300"] = process.argv.slice(2);
if (!input) {
  console.error("사용법: npx tsx scripts/eval-drugs-hira.ts <원본.csv> [출력.csv] [개수]");
  process.exit(1);
}

const UNIT: [RegExp, string][] = [
  [/밀리그램$/, "mg"],
  [/마이크로그램$/, "mcg"],
  [/그램$/, "g"],
];

function strengthOf(spec: string): string | null {
  for (const [re, unit] of UNIT) if (re.test(spec)) return spec.replace(re, unit);
  return null;
}

const lines = fs.readFileSync(input, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
const header = splitCsvLine(lines[0]);
const at = (name: string) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`열 없음: ${name}`);
  return i;
};
const NAME = at("한글상품명");
const SPEC = at("약품규격");
const KIND = at("전문일반구분");
const CANCELED = at("취소일자");

const picked = new Map<string, { name: string; ingredient: string; strength: string }>();
for (const line of lines.slice(1)) {
  const c = splitCsvLine(line);
  if (c[KIND] !== "전문의약품" || c[CANCELED]) continue;
  const full = c[NAME] ?? "";
  if (/비매품|수출명|\(벌크\)/.test(full)) continue;
  const base = full.replace(/\(.*$/, "").trim();
  if (!/(정|캡슐)\d/.test(base) && !/(정|캡슐)$/.test(base)) continue;
  const ingredient = full.match(/\(([^()]+)\)/)?.[1]?.trim() ?? "";
  const strength = strengthOf((c[SPEC] ?? "").trim());
  if (!base || !ingredient || !strength) continue;
  if (!picked.has(base)) picked.set(base, { name: base, ingredient, strength });
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const rows = [...picked.values()].sort((a, b) => (hash(a.name) < hash(b.name) ? -1 : 1)).slice(0, Number(countArg));

const csv = [
  "# 출처: 건강보험심사평가원_약가마스터_의약품표준코드(공공데이터포털 15067462, 2026-11-30 갱신본, 공공누리 제1유형 출처표시).",
  "# scripts/eval-drugs-hira.ts로 고른 표본(전문의약품·정/캡슐·취소 안 됨). 열은 원본에서 바꿔 만든 것이다. 자세한 내용은 eval/SOURCES.md.",
  "품목명,주성분명,함량",
  ...rows.map((r) => [r.name, r.ingredient, r.strength].map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")),
].join("\n");
fs.writeFileSync(output, csv + "\n");
console.log(`${picked.size}개 후보 중 ${rows.length}개 → ${output}`);
