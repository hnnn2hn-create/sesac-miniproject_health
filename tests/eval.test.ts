import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createFakeExtractor } from "@/lib/extraction/fake-extractor";
import { containsRrn } from "@/lib/extraction/rrn";
import { extractionSchema } from "@/lib/extraction/schema";
import { parseDrugCsv, splitCsvLine } from "@/lib/eval/drugs";
import { createNoisyFakeExtractor, noisyCopy } from "@/lib/eval/noisy-fake";
import { FORM_H, FORM_W, isCovered, renderForm, rrnTextBox, templateMaskRegions } from "@/lib/eval/render";
import { evaluateOne, SYNTHETIC_TEMPLATE_ID, type EvalInput } from "@/lib/eval/run";
import { bootstrapLowerBound, buildReport, compareExtraction, summarize, valuesMatch, type DocResult } from "@/lib/eval/score";
import { assignSplits, EVAL_SEED, generateSynthetic, SYNTHETIC_TEST, SYNTHETIC_TOTAL } from "@/lib/eval/synth";

const fixture = parseDrugCsv(readFileSync(join(process.cwd(), "eval", "drugs", "fixture.csv"), "utf8"));

describe("S2-4 약 목록(식약처 허가정보 CSV)", () => {
  it("따옴표·쉼표가 든 칸을 나눈다", () => {
    expect(splitCsvLine('"가,나정 5mg",성분,"1""2"')).toEqual(["가,나정 5mg", "성분", '1"2']);
  });

  it("후보 열 이름(제품명·성분명·분량)을 찾고 빈 이름·중복을 뺀다", () => {
    const rows = parseDrugCsv("﻿# 설명\n제품명,성분명,분량\nA정,a,1mg\n,b,2mg\nA정,a,1mg\nB캡슐,b,\n");
    expect(rows).toEqual([
      { name: "A정", ingredient: "a", strength: "1mg" },
      { name: "B캡슐", ingredient: "b", strength: "" },
    ]);
  });

  it("약 이름 열이 없으면 오류", () => {
    expect(() => parseDrugCsv("성분,함량\na,1\n")).toThrow();
  });

  it("예시 목록은 30개", () => {
    expect(fixture).toHaveLength(30);
  });
});

describe("S2-4 합성 평가셋(D-11) 생성·분할 고정", () => {
  const a = generateSynthetic(fixture, EVAL_SEED);

  it("AC-F01-5 전체 60장·test 40장·train 20장", () => {
    expect(a).toHaveLength(SYNTHETIC_TOTAL);
    expect(a.filter((s) => s.split === "test")).toHaveLength(SYNTHETIC_TEST);
    expect(a.filter((s) => s.split === "train")).toHaveLength(SYNTHETIC_TOTAL - SYNTHETIC_TEST);
  });

  it("같은 시드면 생성·분할이 똑같다", () => {
    expect(generateSynthetic(fixture, EVAL_SEED)).toEqual(a);
    expect(generateSynthetic(fixture, EVAL_SEED + 1)).not.toEqual(a);
  });

  it("분할은 약 목록이 바뀌어도 id 기준으로 같다", () => {
    const other = generateSynthetic(fixture.slice(0, 5), EVAL_SEED);
    expect(other.map((s) => [s.id, s.split])).toEqual(a.map((s) => [s.id, s.split]));
  });

  it("assignSplits는 test 개수를 지킨다", () => {
    const m = assignSplits(["a", "b", "c", "d", "e"], 7, 2);
    expect([...m.values()].filter((v) => v === "test")).toHaveLength(2);
  });

  it("정답은 모두 부록 A 저장 형식을 통과하고, 약 이름은 목록에서 뽑았다", () => {
    const names = new Set(fixture.map((d) => d.name));
    for (const s of a) {
      expect(extractionSchema.safeParse(s.truth).success).toBe(true);
      for (const it of s.truth.fields.items) expect(names.has(it.drug_name.value as string)).toBe(true);
    }
  });

  it("인쇄 값의 주민등록번호는 형식이 맞는 가상값이고 정답에는 없다", () => {
    for (const s of a) {
      expect(containsRrn(s.form.rrn)).toBe(true);
      expect(containsRrn(JSON.stringify(s.truth))).toBe(false);
    }
  });

  it("저장소의 manifest 분할은 현재 생성 결과와 같다(분할 고정)", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "eval", "synthetic", "manifest.json"), "utf8"));
    expect(manifest.seed).toBe(EVAL_SEED);
    expect(manifest.test).toEqual(a.filter((s) => s.split === "test").map((s) => s.id));
  });
});

describe("S2-4 채점", () => {
  const truth = generateSynthetic(fixture, EVAL_SEED)[0].truth;

  it("값 비교는 NFKC·공백 정리 후 완전 일치", () => {
    expect(valuesMatch("식후  30분 ", "식후 30분")).toBe(true);
    expect(valuesMatch("５mg", "5mg")).toBe(true);
    expect(valuesMatch(1, 1)).toBe(true);
    expect(valuesMatch(1, 1.5)).toBe(false);
    expect(valuesMatch(null, undefined)).toBe(true);
    expect(valuesMatch(null, "x")).toBe(false);
  });

  it("정답과 같으면 모든 필드 맞음, 추출 실패(null)면 모두 틀림, not_extracted는 세지 않음", () => {
    const same = compareExtraction(truth, truth);
    expect(same.every((f) => f.correct)).toBe(true);
    expect(same.some((f) => f.path === "patient_name")).toBe(false);
    expect(compareExtraction(truth, null).every((f) => !f.correct)).toBe(true);
    expect(same.filter((f) => f.critical).map((f) => f.path)).toContain("prescribed_on");
  });

  it("약 행이 빠지면 그 행 필드는 틀림", () => {
    const fewer = structuredClone(truth);
    fewer.fields.items = fewer.fields.items.slice(0, 1);
    const res = compareExtraction(truth, fewer);
    const wrong = res.filter((f) => !f.correct);
    expect(wrong.length).toBe((truth.fields.items.length - 1) * 6);
  });

  const doc = (id: string, correct: boolean[], extra: Partial<DocResult> = {}): DocResult => ({
    id,
    source: "synthetic",
    split: "test",
    tags: [],
    maskMiss: false,
    identifierInOutput: false,
    status: "ok",
    fields: correct.map((c, i) => ({ path: `f${i}`, critical: true, correct: c })),
    ...extra,
  });

  it("critical 일치율은 필드 단위 점추정, 부트스트랩 하한은 시드 고정·점추정 이하", () => {
    const docs = [doc("a", [true, true]), doc("b", [true, false]), doc("c", [true, true, true, true])];
    const s = summarize(docs);
    expect(s.criticalExactMatch).toBeCloseTo(7 / 8);
    expect(s.documentsAllCriticalCorrect).toBe(2);
    expect(bootstrapLowerBound(docs, 500, 3)).toBe(bootstrapLowerBound(docs, 500, 3));
    expect(s.bootstrapLower95!).toBeLessThanOrEqual(s.criticalExactMatch!);
    expect(bootstrapLowerBound([])).toBeNull();
  });

  it("합성 test·train·실촬영을 따로, 실촬영은 태그별로 묶는다", () => {
    const docs = [
      doc("t", [true]),
      doc("r", [false], { split: "train" }),
      doc("p1", [true], { source: "photo", split: "photo", tags: ["구김"], maskMiss: true }),
      doc("p2", [false], { source: "photo", split: "photo", tags: ["구김", "조명"] }),
    ];
    const r = buildReport({ provider: "x", modelId: "x", promptVersion: "x", ranAt: "t", seed: 1 }, docs);
    expect(r.syntheticTest.criticalExactMatch).toBe(1);
    expect(r.syntheticTrain.criticalExactMatch).toBe(0);
    expect(r.photo.documents).toBe(2);
    expect(r.photo.maskMisses).toBe(1);
    expect(r.photoByTag["구김"].documents).toBe(2);
    expect(r.photoByTag["조명"].criticalExactMatch).toBe(0);
  });
});

describe("S2-4 가림 누락(D-12)·가짜 추출기", () => {
  it("합성 서식의 주민등록번호 글자 영역은 템플릿 가림 영역에 덮인다", () => {
    const masks = templateMaskRegions();
    for (const s of generateSynthetic(fixture, EVAL_SEED)) expect(isCovered(rrnTextBox(s.form.rrn), masks)).toBe(true);
  });

  it("영역이 조금이라도 밖으로 나가면 누락", () => {
    const [rrn] = templateMaskRegions().filter((r) => r.kind === "rrn");
    expect(isCovered({ x: rrn.x + rrn.w - 5, y: rrn.y + 5, w: 10, h: 5 }, [rrn])).toBe(false);
  });

  it("흔드는 가짜 추출기는 시드가 같으면 같은 결과", () => {
    const t = generateSynthetic(fixture, EVAL_SEED)[1].truth;
    expect(noisyCopy(t, 5)).toEqual(noisyCopy(t, 5));
    expect(compareExtraction(t, noisyCopy(t, 5, { critical: 0, standard: 0 })).every((f) => f.correct)).toBe(true);
    expect(compareExtraction(t, noisyCopy(t, 5, { critical: 1, standard: 1 })).filter((f) => f.critical).every((f) => !f.correct)).toBe(true);
  });

  async function input(): Promise<EvalInput> {
    const s = generateSynthetic(fixture, EVAL_SEED)[0];
    return {
      id: s.id,
      source: "synthetic",
      split: s.split,
      tags: [],
      image: new Uint8Array(await renderForm(s.form)),
      width: FORM_W,
      height: FORM_H,
      rrnBoxes: [rrnTextBox(s.form.rrn)],
      maskRegions: templateMaskRegions().map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h })),
      templateId: SYNTHETIC_TEMPLATE_ID,
      truth: s.truth,
    };
  }

  it("AC-F01-5 실행 한 건: 가리기 → 가림 확인 → 추출 → 번호 검사 → 스키마 → 채점(오차 0이면 모두 맞음)", async () => {
    const i = await input();
    const res = await evaluateOne(i, createNoisyFakeExtractor(i.truth, i.id, 1, { critical: 0, standard: 0 }));
    expect(res.status).toBe("ok");
    expect(res.maskMiss).toBe(false);
    expect(res.fields.every((f) => f.correct)).toBe(true);
  }, 30_000);

  it("출력에 주민등록번호가 있으면 identifier_detected·모든 필드 틀림", async () => {
    const i = await input();
    const leak = createFakeExtractor(() => ({ rawText: '{"x":"900101-1234567"}' }));
    const res = await evaluateOne(i, leak);
    expect(res.status).toBe("identifier_detected");
    expect(res.identifierInOutput).toBe(true);
    expect(res.fields.every((f) => !f.correct)).toBe(true);
  }, 30_000);

  it("템플릿을 선언했는데 주민등록번호 칸이 빠지면 가림 확인에서 멈추고 누락 1건(mask_rejected)", async () => {
    const i = await input();
    const fake = createNoisyFakeExtractor(i.truth, i.id, 1);
    // 영역을 더 선언하면 실행기가 그 자리도 칠하므로 통과한다.
    const moved = { ...i, maskRegions: [...i.maskRegions, { kind: "manual" as const, x: 100, y: 1500, w: 50, h: 50 }] };
    expect((await evaluateOne(moved, fake)).status).toBe("ok");
    // 템플릿 id를 선언했는데 rrn 칸이 빠지면 거부된다.
    const missing = { ...i, maskRegions: i.maskRegions.filter((r) => r.kind !== "rrn") };
    const res = await evaluateOne(missing, fake);
    expect(res.status).toBe("mask_rejected");
    expect(res.maskMiss).toBe(true);
  }, 30_000);
});
