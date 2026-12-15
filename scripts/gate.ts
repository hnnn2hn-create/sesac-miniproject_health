// `npm run gate`: 정확도 게이트 판정(S3-3). eval/reports의 최신 평가 리포트(npm run eval)와 최신 마스킹 리포트(npm run eval:mask)를 읽어
// 기준마다 PASS / FAIL / NOT_MEASURED를 출력한다. 가짜 추출기 정확도는 NOT_MEASURED. FAIL이 있으면 종료 코드 1.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gateMarkdown, judgeGate, overallVerdict, type GateInputs } from "@/lib/eval/gate";
import type { MaskingReport } from "@/lib/eval/masking";
import type { EvalReport } from "@/lib/eval/score";

const REPORTS = join(process.cwd(), "eval", "reports");

function latest(match: (name: string) => boolean): string | null {
  if (!existsSync(REPORTS)) return null;
  const names = readdirSync(REPORTS).filter((n) => n.endsWith(".json") && match(n)).sort();
  return names.length ? join(REPORTS, names[names.length - 1]) : null;
}

const accPath = latest((n) => !n.endsWith("-masking.json"));
const maskPath = latest((n) => n.endsWith("-masking.json"));
const acc = accPath ? (JSON.parse(readFileSync(accPath, "utf8")) as { report: EvalReport }).report : null;
const mask = maskPath ? (JSON.parse(readFileSync(maskPath, "utf8")) as { report: MaskingReport }).report : null;

const inputs: GateInputs = { accuracy: acc, masking: mask };
const criteria = judgeGate(inputs);
console.log(`평가 리포트: ${accPath ? basename(accPath) : "없음"}`);
console.log(`마스킹 리포트: ${maskPath ? basename(maskPath) : "없음"}\n`);
console.log(gateMarkdown(criteria));
if (overallVerdict(criteria) === "FAIL") process.exit(1);
