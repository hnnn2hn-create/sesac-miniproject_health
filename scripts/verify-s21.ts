// `npm run verify:s21`: S2-1 완료 기준의 "실제 LLM 호출 1회 수동 확인"과 서류 1건 원가 측정(NFR-18).
// 가상 처방전 샘플(npm run samples, 가상 이름·가상 번호)을 기기와 같은 방법으로 가린 뒤(템플릿의 이름·주민등록번호 칸을 검게 칠하고
// EXIF 없는 JPEG로 다시 만듦), 워커 가림 확인(checkPage)을 통과한 경우에만 Claude를 1번 부른다.
// 결과는 워커와 같은 순서로 검사한다: 주민등록번호 형식 → 저장 형식(1.3.0) → 규칙 검증(V-01~V-05).
// 키는 .env.local의 ANTHROPIC_API_KEY(또는 환경 변수). 호출 1회 비용은 출력의 cost_usd로 확인한다.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { ANTHROPIC_MODEL_ID, createAnthropicExtractor } from "@/lib/extraction/anthropic";
import { PROMPT_VERSION } from "@/lib/extraction/prompt";
import { costUsd } from "@/lib/extraction/provider";
import { containsRrn } from "@/lib/extraction/rrn";
import { extractionSchema } from "@/lib/extraction/schema";
import { buildFieldRows } from "@/lib/extraction/validate";
import { KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import { checkPage } from "@/lib/worker/mask-check";

/** .env.local에서 ANTHROPIC_API_KEY 한 줄만 읽는다(다른 값은 건드리지 않음). */
function apiKey(): string | null {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const file = join(process.cwd(), ".env.local");
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith("ANTHROPIC_API_KEY="));
  const value = line?.slice("ANTHROPIC_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
  return value ? value : null;
}

async function maskedSample(): Promise<{ jpeg: Uint8Array; width: number; height: number; regions: ReturnType<typeof templateRegions> }> {
  const file = join(process.cwd(), ".data", "samples", "rx-template.jpg");
  if (!existsSync(file)) throw new Error("가상 샘플이 없습니다. 먼저 npm run samples 를 실행하세요.");
  const img = sharp(readFileSync(file)).rotate();
  const { width, height } = await img.metadata();
  if (!width || !height) throw new Error("샘플 크기를 읽지 못했습니다.");
  const regions = templateRegions(KR_PRESCRIPTION_V1, width, height);
  const boxes = regions.map((r) => ({
    input: { create: { width: r.w, height: r.h, channels: 3 as const, background: "#000" } },
    left: r.x,
    top: r.y,
  }));
  // 기기와 같이: 칠하고 JPEG 품질 0.9로 다시 인코딩(EXIF 없음)
  const jpeg = new Uint8Array(await img.composite(boxes).jpeg({ quality: 90 }).toBuffer());
  return { jpeg, width, height, regions };
}

async function main() {
  // --dry: 가리기와 가림 확인까지만 하고 호출하지 않는다(키 없이 준비 상태 확인).
  const dry = process.argv.includes("--dry");
  const key = apiKey();
  if (!key && !dry) {
    console.error("ANTHROPIC_API_KEY가 없습니다. .env.local에 넣은 뒤 다시 실행하세요(호출하지 않았습니다).");
    process.exit(1);
  }

  const page = await maskedSample();
  const check = await checkPage(
    page.jpeg,
    {
      page_no: 1,
      mask_regions: page.regions.map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h })),
      template_id: KR_PRESCRIPTION_V1.id,
      no_identifier_confirmed: false,
      width_px: page.width,
      height_px: page.height,
    },
    1,
  );
  if (!check.ok) {
    console.error(`가림 확인 실패(${check.reason}). 호출하지 않았습니다.`);
    process.exit(1);
  }
  if (dry || !key) {
    console.log("가림 확인 통과(--dry: 호출하지 않음)");
    return;
  }
  console.log("가림 확인 통과 → Claude 1회 호출");

  const extractor = createAnthropicExtractor(key);
  const t0 = performance.now();
  const result = await extractor.extract({ pages: [{ page_no: 1, jpeg: page.jpeg }], declaredType: null });
  const latencyMs = Math.round(performance.now() - t0);
  const cost = costUsd(ANTHROPIC_MODEL_ID, result.usage);

  const summary: Record<string, unknown> = {
    model_id: ANTHROPIC_MODEL_ID,
    prompt_version: PROMPT_VERSION,
    latency_ms: latencyMs,
    input_tokens: result.usage.input_tokens,
    output_tokens: result.usage.output_tokens,
    cost_usd: cost,
    identifier_detected: containsRrn(result.rawText),
  };
  if (summary.identifier_detected) {
    console.log(JSON.stringify(summary, null, 2));
    console.error("원출력에 주민등록번호 형식이 있습니다. 실제 워커라면 저장하지 않고 페이지를 숨깁니다.");
    process.exit(2);
  }

  const parsed = extractionSchema.safeParse(JSON.parse(result.rawText));
  summary.schema_valid = parsed.success;
  if (parsed.success) {
    const { rows, report } = buildFieldRows(parsed.data);
    summary.document_type = parsed.data.document_type;
    summary.fields = rows.length;
    summary.needs_attention = rows.filter((r) => r.needs_attention).length;
    summary.failed_rules = report.failed;
    // 가상 샘플 값이므로 눈으로 대조할 수 있게 critical 값만 보여 준다(실제 서류에는 이 스크립트를 쓰지 않는다).
    summary.critical_values = rows.filter((r) => r.risk_tier === "critical").map((r) => `${r.field_path} = ${JSON.stringify(r.value_json)}`);
  }
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((e) => {
  console.error(`실패: ${e instanceof Error ? e.message : "unknown"}`);
  process.exit(1);
});
