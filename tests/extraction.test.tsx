// S2-1 서류 단위 추출(F-01-R12·R13, F-01-R2c ②, M-01, M-04 V-01~V-05, E2·E3, NFR-18).
// LLM은 고정 응답(가짜 추출기)으로 대신한다. DB 함수·RLS·감사 기록은 supabase/tests/10_extraction.test.sql.
import { readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewScreen } from "@/components/demo/screens/review";
import { ko } from "@/lib/copy/ko";
import { createMemoryObjectStore } from "@/lib/data/memory";
import type { DemoStore } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { ANTHROPIC_MODEL_ID, createAnthropicExtractor } from "@/lib/extraction/anthropic";
import { fakeExtract } from "@/lib/extraction/fake";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { costUsd, ExtractorError, unconfiguredExtractor } from "@/lib/extraction/provider";
import { containsRrn, valueContainsRrn } from "@/lib/extraction/rrn";
import { EXTRACTABLE_TYPES, extractionSchema, extractionWireSchema } from "@/lib/extraction/schema";
import { buildFieldRows, canConfirmUnit, findDuplicateDocument, itemIndexOf, pendingChecks } from "@/lib/extraction/validate";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { parseDrugCsv } from "@/lib/eval/drugs";
import { findDrugCandidates } from "@/lib/meds/drug-candidates";
import type { ExtractionBackend } from "@/lib/worker/extract";
import { runWorker, type WorkerBackend } from "@/lib/worker/run";

const NOW = new Date("2026-12-16T03:00:00Z"); // KST 2026-12-16 12:00

// ── 시연 저장소에 "가림 확인을 마친 서류 + 대기 중인 추출 작업"을 만든다 ──
function setup(options: { pages?: number; type?: "prescription" | "medical_receipt" } = {}) {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const built = buildStore(seed, "2026-12-14");
  if (!built.ok) throw new Error(built.errors.join("\n"));
  const store: DemoStore = built.store;
  const clock = { t: NOW.getTime() };
  const now = () => new Date(clock.t);
  const objects = createMemoryObjectStore();
  const backend = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects, now });
  const docId = "doc-s21";
  const pages = options.pages ?? 1;
  store.documents.push({
    id: docId,
    profile_id: "p-youngsoo",
    document_type: options.type ?? "prescription",
    document_type_source: "user",
    status: "extracting",
    issued_at: null,
    institution_name: null,
    identifier_masked: true,
    created_at: NOW.toISOString(),
  });
  store.document_pages = [];
  for (let n = 1; n <= pages; n += 1) {
    const path = `p-youngsoo/${docId}/${n}.jpg`;
    store.document_pages.push({
      id: `page-${n}`,
      document_id: docId,
      page_no: n,
      storage_path: path,
      mask_regions: [],
      template_id: null,
      no_identifier_confirmed: true,
      sha256: "0".repeat(64),
      width_px: 10,
      height_px: 10,
      masked_at: NOW.toISOString(),
      hidden_at: null,
      created_at: NOW.toISOString(),
    });
    objects.objects.set(path, new Uint8Array([0xff, 0xd8, 0xff, n]));
  }
  store.jobs = [
    {
      id: "job-extract",
      kind: "extract",
      document_id: docId,
      page_no: null,
      status: "queued",
      attempts: 0,
      run_after: NOW.toISOString(),
      locked_until: null,
      last_error_code: null,
      created_at: NOW.toISOString(),
    },
  ];
  const doc = () => store.documents.find((d) => d.id === docId)!;
  const ext = () => (store.extractions ?? []).filter((e) => e.document_id === docId);
  const fields = () => (store.extraction_fields ?? []).filter((f) => ext().some((e) => e.id === f.extraction_id));
  return { store, clock, backend, docId, doc, ext, fields };
}

const outcomes = (logs: { outcome: string }[]) => logs.map((l) => l.outcome);

describe("F-01-R2c ② 주민등록번호 형식 검사", () => {
  it.each([
    ["하이픈 있음", "번호 900101-1234567"],
    ["하이픈 없음", "9001011234567"],
    ["2000년대(성별 3)", "050315-3123456"],
    ["외국인(성별 5)", "880229 5123456"],
    ["JSON 숫자 값", '{"value":9001012234567}'],
    ["하이픈 앞뒤 공백", "900101 - 1234567"],
    ["대시(–)", "900101–1234567"],
    ["전각 숫자", "９００１０１－１２３４５６７"],
  ])("%s → 검출", (_, text) => {
    expect(containsRrn(text)).toBe(true);
  });

  it.each([
    ["없는 날짜(2월 30일)", "900230-1234567"],
    ["성별 자리 9", "900101-9234567"],
    ["성별 자리 0", "900101-0234567"],
    ["12자리", "900101-123456"],
    ["더 긴 숫자열의 일부", "19001011234567"],
    ["전화번호", "010-1234-5678"],
    ["처방 코드·금액", "AA254 12000 2026-11-02"],
    ["윤년 아닌 해 2월 29일(1900)", "000229-1234567"],
    ["소수점 뒤 숫자", "0.9001011234567"],
  ])("%s → 검출 안 함", (_, text) => {
    expect(containsRrn(text)).toBe(false);
  });

  it("값 트리 어디에 있어도 찾는다", () => {
    expect(valueContainsRrn({ a: [{ b: "x" }, { c: "주민 800101-2123456" }] })).toBe(true);
    expect(valueContainsRrn({ a: [1, "2", null, { c: 3.5 }] })).toBe(false);
  });
});

describe("M-04 규칙 검증과 필드 행(8.10, 8.3, F-01-R5)", () => {
  it("V-02·V-03·V-04·V-05·V-01: 가짜 결과에 넣은 실패 필드를 정확히 잡는다", () => {
    const failedOf = (type: (typeof EXTRACTABLE_TYPES)[number]) =>
      buildFieldRows(fakeExtract(type), NOW).report.failed.map((f) => `${f.path}:${f.rule}`);
    expect(failedOf("prescription")).toEqual(["items[1].total_days:V-02", "items[2].times_per_day:V-02"]);
    expect(failedOf("pharmacy_receipt")).toEqual(["items[1].drug_name:V-03"]);
    expect(failedOf("medical_receipt")).toEqual(["amounts.total_paid:V-04"]);
    expect(failedOf("itemized_bill")).toEqual(["lines[1].amount:V-05"]);
    expect(failedOf("diagnosis_certificate")).toEqual(["onset_on:V-01"]);
  });

  it("V-01 미래 날짜·잘못된 날짜, V-02 1회량 0, V-03 같은 약 두 번", () => {
    const rx = fakeExtract("prescription");
    rx.issued_at.value = "2026-12-17"; // 오늘(KST 12-16) 다음 날
    rx.fields.prescribed_on.value = "2026-02-30";
    rx.fields.items[0].dose_per_time.value = 0;
    rx.fields.items[1].drug_name.value = " 암로디핀베실산염정 5mg"; // 공백만 다른 같은 약
    const failed = buildFieldRows(rx, NOW).report.failed.map((f) => `${f.path}:${f.rule}`);
    expect(failed).toEqual(
      expect.arrayContaining([
        "issued_at:V-01",
        "prescribed_on:V-01",
        "items[0].dose_per_time:V-02",
        "items[1].drug_name:V-03",
      ]),
    );
  });

  it("V-04 허용 오차 ±10원 안이면 통과", () => {
    const mr = fakeExtract("medical_receipt");
    mr.fields.amounts!.total_paid.value = 4510;
    const row = buildFieldRows(mr, NOW).rows.find((r) => r.field_path === "amounts.total_paid");
    expect(row).toMatchObject({ validation_status: "pass", needs_attention: false, risk_tier: "standard" });
  });

  it("위험 등급(8.3)과 needs_attention: 규칙 실패, critical 값 없음·낮은 신뢰도", () => {
    const { rows } = buildFieldRows(fakeExtract("prescription"), NOW);
    const by = (p: string) => rows.find((r) => r.field_path === p)!;
    expect(by("items[0].drug_name")).toMatchObject({ risk_tier: "critical", validation_status: "pass", needs_attention: false });
    expect(by("institution")).toMatchObject({ risk_tier: "standard", validation_status: "not_applicable" });
    expect(by("items[1].total_days")).toMatchObject({ validation_status: "fail", needs_attention: true });
    // 읽지 못한 critical 필드(용법)는 규칙 밖이어도 확인 필요
    expect(by("items[2].instructions")).toMatchObject({ value_json: null, absent_reason: "unreadable", needs_attention: true });
    // 서류에 없는 선택 필드(standard)는 확인 필요 아님
    expect(by("diagnosis_code")).toMatchObject({ absent_reason: "not_on_document", needs_attention: false });
  });

  it("환자 이름(추출 안 함, Q-32)은 저장하지 않는다", () => {
    for (const type of EXTRACTABLE_TYPES) {
      expect(buildFieldRows(fakeExtract(type), NOW).rows.some((r) => r.field_path === "patient_name")).toBe(false);
    }
  });

  it("필드 경로 형식이 DB 제약(8.2 field_path)과 맞는다", () => {
    const re = /^[a-z_]+(\[[0-9]+\])?(\.[a-z_]+(\[[0-9]+\])?)*$/;
    for (const type of EXTRACTABLE_TYPES) {
      for (const r of buildFieldRows(fakeExtract(type), NOW).rows) expect(r.field_path).toMatch(re);
    }
  });

  it("모델 출력 형식(wire)은 저장 형식(strict)보다 느슨하고, 가짜 결과는 둘 다 통과한다", () => {
    const rx = fakeExtract("prescription");
    expect(extractionWireSchema.safeParse(rx).success).toBe(true);
    const badBbox = { ...rx, issued_at: { ...rx.issued_at, source: { page: 1, bbox: [0.1, 0.2] } } };
    expect(extractionWireSchema.safeParse(badBbox).success).toBe(true);
    expect(extractionSchema.safeParse(badBbox).success).toBe(false);
  });
});

describe("확인 화면 규칙(F-01-R6)", () => {
  const { rows } = buildFieldRows(fakeExtract("prescription"), NOW);

  it("약가마스터 약 이름과 제품 함량을 편집 가능한 처방전의 약 칸에만 표시한다", () => {
    const catalog = parseDrugCsv(readFileSync("eval/drugs/hira-sample.csv", "utf8"));
    const rx = fakeExtract("prescription");
    rx.fields.items[0].drug_name.value = "디낙스 정";
    const reviewRows = buildFieldRows(rx, NOW).rows;
    const out = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={reviewRows} drugCatalog={catalog} />);
    expect(out).toContain(ko.demo.review.drugCandidates);
    expect(out).toContain("디낙스정50밀리그램");
    expect(out).toContain("제품 함량 50mg");
    expect(out).toContain("디낙스 정");
    const readonly = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={reviewRows} drugCatalog={catalog} canEdit={false} />);
    expect(readonly).not.toContain(ko.demo.review.drugCandidates);
    expect(findDrugCandidates("디낙스정50mg", catalog)[0]?.name).toBe("디낙스정50밀리그램");
    expect(findDrugCandidates("디낙스정5", catalog).map(({ name }) => name)).not.toContain("디낙스정50밀리그램");
    expect(findDrugCandidates("표본에없는약", catalog)).toEqual([]);
  });

  it("AC-F01-3 모든 필드에 원본 페이지가 있고, 화면은 필드마다 원본 페이지 링크와 강조를 보여 준다", () => {
    expect(rows.every((r) => Number.isInteger(r.source_page) && r.source_page >= 1)).toBe(true);
    const out = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={rows} />);
    // 첫 약의 6개 필드 모두 원본 링크
    expect(out.match(/data-source-page="1"/g)).toHaveLength(6);
    expect(out).toContain(ko.demo.review.sourcePage(1));
  });

  it("AC-F01-4 검증 실패 critical 필드가 남아 있으면 행 확인 버튼이 꺼지고 그 필드 확인을 요구한다", () => {
    const item1 = rows.filter((r) => itemIndexOf(r.field_path) === 1);
    expect(canConfirmUnit(item1, new Set())).toBe(false);
    expect(pendingChecks(item1, new Set()).map((r) => r.field_path)).toEqual(["items[1].total_days"]);
    expect(canConfirmUnit(item1, new Set(["items[1].total_days"]))).toBe(true);

    // 첫 약에 실패 필드를 넣어 화면을 그리면 버튼이 꺼져 있다
    const rx = fakeExtract("prescription");
    rx.fields.items[0].times_per_day.value = 9;
    const out = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={buildFieldRows(rx, NOW).rows} />);
    const button = out.match(new RegExp(`<button[^>]*>${ko.demo.review.confirmItem}</button>`))?.[0] ?? "";
    expect(button).toContain("disabled");
    expect(out).toContain(ko.demo.review.confirmItemDisabled);
    expect(out).toContain(ko.demo.review.needsCheck);
  });

  it("AC-F01-22 같은 프로필·기관·발행일·유형으로 확정된 서류가 있으면 중복 후보로 본다(V-06)", () => {
    const docs = [
      { id: "a", status: "confirmed", document_type: "prescription", issued_at: "2026-11-02", institution_name: "가상내과의원" },
      { id: "b", status: "needs_review", document_type: "prescription", issued_at: "2026-11-02", institution_name: "가상내과의원" },
    ];
    const key = { id: "b", document_type: "prescription", issued_at: "2026-11-02", institution_name: "가상내과의원" };
    expect(findDuplicateDocument(docs, key)?.id).toBe("a");
    expect(findDuplicateDocument(docs, { ...key, institution_name: "다른의원" })).toBeNull();
    expect(findDuplicateDocument(docs, { ...key, document_type: "pharmacy_receipt" })).toBeNull();
    // 경고 문구는 저장(확인) 전에만 뜬다: 처음 그릴 때는 보이지 않는다
    const out = renderToStaticMarkup(<ReviewScreen documentType="prescription" rows={rows} duplicate />);
    expect(out).not.toContain(ko.demo.review.duplicate.title);
  });
});

describe("서류 단위 추출 작업(F-01-R12·R13, M-01)", () => {
  it("가림 확인을 마친 서류 1건을 한 번 추출해 필드를 저장하고 확인 대기로 둔다", async () => {
    const env = setup({ pages: 2 });
    const extractor = createFakeExtractor();
    const logs = await runWorker(env.backend, { extractor });
    expect(outcomes(logs)).toEqual(["extracted"]);
    expect(extractor.calls).toBe(1);
    expect(env.ext()).toHaveLength(1);
    expect(env.ext()[0]).toMatchObject({ status: "done", provider: "fake", schema_version: "1.3.0", job_id: "job-extract" });
    expect(env.fields().length).toBeGreaterThan(10);
    expect(env.doc()).toMatchObject({
      status: "needs_review",
      document_type: "prescription",
      document_type_source: "model",
      issued_at: "2026-11-02",
      institution_name: "가상내과의원",
    });
    expect(env.store.jobs?.[0]).toMatchObject({ status: "done" });
  });

  it("AC-F01-1 가림 확인이 끝나지 않은 서류는 LLM 호출 0건", async () => {
    const env = setup();
    env.store.document_pages![0].masked_at = null;
    env.doc().identifier_masked = false;
    const extractor = createFakeExtractor();
    const logs = await runWorker(env.backend, { extractor });
    expect(extractor.calls).toBe(0);
    expect(outcomes(logs)).not.toContain("extracted");
    expect(env.fields()).toEqual([]);
  });

  it("AC-F01-2 overseas_transfer 미동의(begin이 manual)면 LLM 호출 0건이고 수동 입력으로", async () => {
    const env = setup();
    const backend: WorkerBackend = {
      ...env.backend,
      // DB begin_extraction의 동의 없음 분기를 흉내 낸다(서류 manual·작업 done). 실제 DB 동작은 10_extraction.test.sql이 확인.
      async beginExtraction() {
        env.doc().status = "manual";
        await env.backend.completeJob("job-extract");
        return { outcome: "manual", extraction_id: null, document_type: "prescription" };
      },
    };
    const extractor = createFakeExtractor();
    expect(outcomes(await runWorker(backend, { extractor }))).toEqual(["manual"]);
    expect(extractor.calls).toBe(0);
    expect(env.doc().status).toBe("manual");
    expect(env.store.jobs?.[0].status).toBe("done");
  });

  it("AC-F01-16 pending 행 뒤 철회 → 재시도 때 precheck_extraction 거부, LLM 호출 0건", async () => {
    const env = setup();
    // 첫 시도: 행을 만든 뒤 일시 오류로 재시도 대기
    let first = true;
    const extractor = createFakeExtractor(() => {
      if (first) {
        first = false;
        throw new ExtractorError("llm_timeout");
      }
      return {};
    });
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["retry"]);
    expect(env.ext()).toHaveLength(1);
    const callsBefore = extractor.calls;
    // 철회: precheck가 동의 없음으로 거부
    const backend: WorkerBackend = { ...env.backend, precheckExtraction: async () => ({ ok: false, reason: "no_overseas_consent" }) };
    env.clock.t += 31_000;
    expect(outcomes(await runWorker(backend, { extractor }))).toEqual(["blocked"]);
    expect(extractor.calls).toBe(callsBefore);
    expect(env.ext()).toHaveLength(1);
    expect(env.ext()[0]).toMatchObject({ status: "failed", error_code: "precheck_no_overseas_consent" });
    expect(env.doc().status).toBe("manual");
  });

  it("F-01-R12 호출 순서: begin → precheck → LLM → 저장", async () => {
    const env = setup();
    const order: string[] = [];
    const wrap = <K extends keyof ExtractionBackend>(k: K) =>
      (async (...args: unknown[]) => {
        order.push(k);
        return (env.backend[k] as (...a: unknown[]) => unknown)(...args);
      }) as WorkerBackend[K];
    const backend: WorkerBackend = {
      ...env.backend,
      beginExtraction: wrap("beginExtraction"),
      precheckExtraction: wrap("precheckExtraction"),
      finishExtraction: wrap("finishExtraction"),
    };
    const extractor = createFakeExtractor(() => {
      order.push("llm");
      return {};
    });
    await runWorker(backend, { extractor });
    expect(order).toEqual(["beginExtraction", "precheckExtraction", "llm", "finishExtraction"]);
  });

  it("AC-F01-20 필드 값에 주민등록번호 형식 → 필드 0건, failed(identifier_detected), 모든 페이지 숨김, 경보 1건", async () => {
    const env = setup({ pages: 2 });
    const leaked = fakeExtract("prescription");
    leaked.fields.items[0].instructions.value = "환자 800101-1234567 아침 식후";
    const extractor = createFakeExtractor(() => ({ rawText: JSON.stringify(leaked), usage: { input_tokens: 1000, output_tokens: 200 } }));
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["identifier_detected"]);
    expect(env.fields()).toEqual([]);
    expect(env.ext()[0]).toMatchObject({ status: "failed", error_code: "identifier_detected", raw_json: null });
    expect(env.doc()).toMatchObject({ status: "failed", failure_code: "identifier_detected" });
    expect(env.store.document_pages!.every((p) => p.hidden_at !== null)).toBe(true);
    expect(env.store.ops_alerts).toHaveLength(1);
    expect(env.store.ops_alerts![0]).toMatchObject({ kind: "identifier_detected", document_id: env.docId });
  });

  it("F-01-R2c ② 스키마가 깨진 원출력이어도 번호 형식이면 저장하지 않는다", async () => {
    const env = setup();
    const extractor = createFakeExtractor(() => ({ rawText: '{"broken": "9001011234567"' }));
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["identifier_detected"]);
    expect(env.doc().failure_code).toBe("identifier_detected");
  });

  it("E3 스키마 위반은 같은 extractions 행으로 1회 재시도해 성공하면 저장", async () => {
    const env = setup();
    let n = 0;
    const extractor = createFakeExtractor(() => (n++ === 0 ? { rawText: '{"schema_version":"1.3.0"}' } : {}));
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["retry"]);
    expect(env.ext()).toHaveLength(1);
    expect(env.ext()[0].status).toBe("pending");
    env.clock.t += 31_000;
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["extracted"]);
    expect(env.ext()).toHaveLength(1);
    expect(env.ext()[0].status).toBe("done");
  });

  it("E3 두 번 실패하면 같은 행 failed, 서류 failed(extract_failed) → 수동 입력 안내", async () => {
    const env = setup();
    const extractor = createFakeExtractor(() => {
      throw new ExtractorError("llm_error");
    });
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["retry"]);
    env.clock.t += 31_000;
    expect(outcomes(await runWorker(env.backend, { extractor }))).toEqual(["failed"]);
    expect(extractor.calls).toBe(2);
    expect(env.ext()).toHaveLength(1);
    expect(env.ext()[0]).toMatchObject({ status: "failed", error_code: "llm_error" });
    expect(env.doc()).toMatchObject({ status: "failed", failure_code: "extract_failed" });
  });

  it("키 없는 실제 모드는 재시도 없이 바로 실패(수동 입력 안내), 외부 호출 0건", async () => {
    const env = setup();
    expect(outcomes(await runWorker(env.backend, { extractor: unconfiguredExtractor }))).toEqual(["failed"]);
    expect(env.ext()[0]).toMatchObject({ status: "failed", error_code: "llm_not_configured" });
    expect(env.doc().failure_code).toBe("extract_failed");
  });

  it("실행 막바지(집기 허용 시간 뒤)에는 추출 작업을 새로 집지 않는다(60초 제한)", async () => {
    const env = setup();
    let t = 0;
    const logs = await runWorker(env.backend, { extractor: createFakeExtractor(), now: () => (t += 6_000), extractClaimWindowMs: 10_000 });
    expect(logs).toEqual([]);
    expect(env.store.jobs?.[0].status).toBe("queued");
  });

  it("추출할 서류가 아니면(이미 끝남) 작업을 닫는다", async () => {
    const env = setup();
    env.doc().status = "needs_review";
    expect(outcomes(await runWorker(env.backend, { extractor: createFakeExtractor() }))).toEqual(["skipped"]);
    expect(env.store.jobs?.[0].status).toBe("done");
  });

  it("추출 모듈을 넘기지 않은 실행은 추출 작업을 집지 않는다", async () => {
    const env = setup();
    expect(await runWorker(env.backend)).toEqual([]);
    expect(env.store.jobs?.[0].status).toBe("queued");
  });

  it("NFR-18 토큰 수와 서류 1건 원가를 행에 남긴다", async () => {
    const env = setup();
    const extractor = Object.assign(createFakeExtractor(() => ({ usage: { input_tokens: 3000, output_tokens: 1200 } })), {
      modelId: ANTHROPIC_MODEL_ID,
    });
    await runWorker(env.backend, { extractor });
    // Sonnet 5.5: 입력 $2, 출력 $10 / 100만 토큰 → 0.006 + 0.012
    expect(env.ext()[0]).toMatchObject({ input_tokens: 3000, output_tokens: 1200, cost_usd: 0.018 });
    expect(costUsd("unknown-model", { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });

  it("V-06 같은 조건의 확정 서류가 있으면 validation_report에 중복 후보를 남긴다", async () => {
    const env = setup();
    env.store.documents.push({
      id: "doc-old",
      profile_id: "p-youngsoo",
      document_type: "prescription",
      status: "confirmed",
      issued_at: "2026-11-02",
      institution_name: "가상내과의원",
    });
    await runWorker(env.backend, { extractor: createFakeExtractor() });
    expect(env.ext()[0].validation_report).toMatchObject({ duplicate_document_id: "doc-old" });
  });

  it("처리 기록에는 결과 코드만 있다(값·경로 없음, NFR-07)", async () => {
    const env = setup();
    const logs = await runWorker(env.backend, { extractor: createFakeExtractor() });
    expect(JSON.stringify(logs)).not.toMatch(/p-youngsoo|\.jpg|암로디핀|가상내과/);
  });
});

describe("Anthropic 추출기(M-01, 고정 응답)", () => {
  type CreateParams = Anthropic.MessageCreateParamsNonStreaming;
  function fakeClient(reply: Partial<Anthropic.Message> | Error) {
    const calls: CreateParams[] = [];
    const client = {
      messages: {
        create: async (params: CreateParams) => {
          calls.push(params);
          if (reply instanceof Error) throw reply;
          return reply;
        },
      },
    } as unknown as Anthropic;
    return { client, calls };
  }
  const pages = [
    { page_no: 1, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 1]) },
    { page_no: 2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 2]) },
  ];

  it("서류 1건의 모든 페이지를 JPEG로 보내고 구조화 출력 형식을 붙인다(원본·프로필 정보 없음)", async () => {
    const text = JSON.stringify(fakeExtract("prescription"));
    const { client, calls } = fakeClient({
      content: [{ type: "text", text, citations: null }],
      stop_reason: "end_turn",
      usage: { input_tokens: 2500, output_tokens: 900 } as Anthropic.Usage,
    });
    const result = await createAnthropicExtractor("test-key", client).extract({ pages, declaredType: "prescription" });
    expect(result).toEqual({ rawText: text, usage: { input_tokens: 2500, output_tokens: 900 } });
    const req = calls[0];
    expect(req.model).toBe("claude-sonnet-5-5");
    expect(req.output_config?.format?.type).toBe("json_schema");
    const content = req.messages[0].content as Anthropic.ContentBlockParam[];
    const images = content.filter((b) => b.type === "image");
    expect(images).toHaveLength(2);
    expect(images[0]).toMatchObject({ source: { type: "base64", media_type: "image/jpeg" } });
    // 사용자가 고른 유형·프로필 정보는 모델에 보내지 않는다(모델이 분류)
    expect(JSON.stringify(req.messages)).not.toMatch(/prescription|p-youngsoo/);
  });

  it("거부·잘림은 오류 코드로 바꾼다(재시도 대상)", async () => {
    const refuse = fakeClient({ content: [], stop_reason: "refusal", usage: { input_tokens: 1, output_tokens: 0 } as Anthropic.Usage });
    await expect(createAnthropicExtractor("k", refuse.client).extract({ pages, declaredType: null })).rejects.toMatchObject({
      code: "llm_refused",
      final: false,
    });
    const cut = fakeClient({ content: [], stop_reason: "max_tokens", usage: { input_tokens: 1, output_tokens: 0 } as Anthropic.Usage });
    await expect(createAnthropicExtractor("k", cut.client).extract({ pages, declaredType: null })).rejects.toMatchObject({
      code: "llm_truncated",
    });
    const down = fakeClient(new Error("network"));
    await expect(createAnthropicExtractor("k", down.client).extract({ pages, declaredType: null })).rejects.toMatchObject({
      code: "llm_error",
    });
  });
});
