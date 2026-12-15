import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GATE_RULES, judgeGate, overallVerdict, type GateInputs } from "@/lib/eval/gate";
import { diffBox, measureRegions, measureSyntheticVariant, summarizeRegions, variantLayout, MASKING_VARIANTS, type MaskingGroup } from "@/lib/eval/masking";
import { FORM_H, FORM_W, renderForm, templateMaskRegions } from "@/lib/eval/render";
import type { PrintedForm } from "@/lib/eval/synth";
import { decodeGrey } from "@/lib/worker/mask-check";

const acc = (rate: number | null, documents: number) => ({ documents, criticalExactMatch: rate, bootstrapLower95: rate });
const mask = (regions: number, misses: number): MaskingGroup => ({ regions, misses, rejected: 0, notCovered: misses, notPainted: misses });

function inputs(over: Partial<{ provider: string; syn: ReturnType<typeof acc>; photo: ReturnType<typeof acc>; mSyn: MaskingGroup; mPhoto: MaskingGroup }> = {}): GateInputs {
  return {
    accuracy: { provider: over.provider ?? "anthropic", ranAt: "t", syntheticTest: over.syn ?? acc(0.96, 40), photo: over.photo ?? acc(0.91, 20) },
    masking: { ranAt: "t", synthetic: over.mSyn ?? mask(300, 0), photo: over.mPhoto ?? mask(100, 0) },
  };
}

const verdicts = (i: GateInputs) => judgeGate(i).map((c) => c.verdict);

describe("S3-3 게이트 판정(AC-F01-5, NFR-02)", () => {
  it("모든 기준을 넘으면 PASS", () => {
    const c = judgeGate(inputs());
    expect(c.map((x) => x.verdict)).toEqual(["PASS", "PASS", "PASS", "PASS"]);
    expect(overallVerdict(c)).toBe("PASS");
  });

  it("기준값 경계: 합성 95%·실촬영 90%는 통과, 그 아래는 FAIL", () => {
    expect(verdicts(inputs({ syn: acc(0.95, 40), photo: acc(0.9, 20) })).slice(0, 2)).toEqual(["PASS", "PASS"]);
    expect(verdicts(inputs({ syn: acc(0.949, 40), photo: acc(0.899, 20) })).slice(0, 2)).toEqual(["FAIL", "FAIL"]);
  });

  it("가짜 추출기로 잰 정확도는 숫자가 높아도 NOT_MEASURED(PASS가 아님)", () => {
    const c = judgeGate(inputs({ provider: "fake", syn: acc(1, 40), photo: acc(1, 20) }));
    expect(c[0].verdict).toBe("NOT_MEASURED");
    expect(c[1].verdict).toBe("NOT_MEASURED");
    expect(c[0].detail).toContain("모델이 아님");
    expect(overallVerdict(c)).toBe("NOT_MEASURED");
  });

  it("가짜 추출기 정확도가 낮아도 FAIL이 아니라 NOT_MEASURED", () => {
    expect(verdicts(inputs({ provider: "fake", syn: acc(0.5, 40) }))[0]).toBe("NOT_MEASURED");
  });

  it("서류 수가 모자라면 NOT_MEASURED(합성 test 40장, 실촬영 20장)", () => {
    expect(verdicts(inputs({ syn: acc(1, 39), photo: acc(1, 0) })).slice(0, 2)).toEqual(["NOT_MEASURED", "NOT_MEASURED"]);
    expect(verdicts(inputs({ photo: acc(null, 0) }))[1]).toBe("NOT_MEASURED");
  });

  it("마스킹 누락은 1건이라도 FAIL, 표본이 모자라도 누락이 있으면 FAIL", () => {
    expect(verdicts(inputs({ mSyn: mask(300, 1) }))[2]).toBe("FAIL");
    expect(verdicts(inputs({ mPhoto: mask(5, 1) }))[3]).toBe("FAIL");
  });

  it("마스킹 표본이 300개·100개보다 적고 누락이 없으면 NOT_MEASURED", () => {
    expect(verdicts(inputs({ mSyn: mask(299, 0), mPhoto: mask(0, 0) })).slice(2)).toEqual(["NOT_MEASURED", "NOT_MEASURED"]);
    expect(GATE_RULES.syntheticMaskRegions).toBe(300);
    expect(GATE_RULES.photoMaskRegions).toBe(100);
  });

  it("리포트가 없으면 NOT_MEASURED", () => {
    expect(verdicts({ accuracy: null, masking: null })).toEqual(["NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED"]);
  });

  it("종합: FAIL이 하나라도 있으면 FAIL, 아니면 NOT_MEASURED가 있으면 NOT_MEASURED", () => {
    expect(overallVerdict(judgeGate(inputs({ provider: "fake", mSyn: mask(300, 1) })))).toBe("FAIL");
    expect(overallVerdict(judgeGate(inputs({ provider: "fake" })))).toBe("NOT_MEASURED");
  });
});

const sample = JSON.parse(readFileSync(join(process.cwd(), "eval", "synthetic", "samples", "syn-001.json"), "utf8")) as { form: PrintedForm };

describe("S3-3 마스킹 누락 측정(D-12·D-12b)", () => {
  // 300개 전체는 npm run eval:mask가 잰다. 여기서는 EXIF 회전 변형 2개(방향 6·8, 작은 배율)만 본다(npm run check 부하를 줄임).
  it("EXIF 방향 6·8 변형도 기기가 바로 세운 뒤 템플릿 가리기 + 워커 확인으로 누락 없음", async () => {
    expect(MASKING_VARIANTS[1].orientation).toBe(6);
    expect(MASKING_VARIANTS[3].orientation).toBe(8);
    for (const v of [1, 3]) {
      const r = await measureSyntheticVariant("syn-001", sample.form, v);
      expect(r, `변형 ${v}`).toMatchObject({ workerOk: true, covered: true, painted: true, miss: false });
    }
  }, 60_000);

  it("글자 배치 흔들기는 시드로 고정되고 정해진 범위 안", () => {
    expect(variantLayout("syn-001", 2)).toEqual(variantLayout("syn-001", 2));
    for (let v = 0; v < 5; v++) {
      const l = variantLayout(`syn-${v}`, v);
      expect(l.font).toBeGreaterThanOrEqual(34);
      expect(l.font).toBeLessThanOrEqual(44);
      expect(l.dx).toBeGreaterThanOrEqual(10);
      expect(l.dx).toBeLessThanOrEqual(30);
    }
  });

  it("정답 영역은 번호를 넣은 그림과 뺀 그림의 픽셀 차이로 찾는다", async () => {
    const a = await decodeGrey(new Uint8Array(await renderForm(sample.form)));
    const b = await decodeGrey(new Uint8Array(await renderForm({ ...sample.form, rrn: "" })));
    const box = diffBox(a, b)!;
    const rrnArea = templateMaskRegions().find((r) => r.kind === "rrn")!;
    expect(box.w).toBeGreaterThan(150);
    expect(box.x).toBeGreaterThanOrEqual(rrnArea.x);
    expect(box.x + box.w).toBeLessThanOrEqual(rrnArea.x + rrnArea.w);
    expect(diffBox(a, a)).toBeNull();
  });

  it("가림 영역이 번호를 덮지 못했는데 워커가 통과시키면 누락 1건으로 센다", async () => {
    const image = new Uint8Array(await renderForm(sample.form));
    const truth = { x: 950, y: 320, w: 340, h: 50 };
    const [r] = await measureRegions({
      id: "neg",
      source: "photo",
      tags: ["기울기"],
      image,
      width: FORM_W,
      height: FORM_H,
      truthBoxes: [truth],
      maskRegions: [{ kind: "manual", x: 950, y: 380, w: 340, h: 60 }],
      templateId: null,
    });
    expect(r).toMatchObject({ workerOk: true, covered: false, painted: false, miss: true });
    expect(summarizeRegions([r])).toEqual({ regions: 1, misses: 1, rejected: 0, notCovered: 1, notPainted: 1 });
  });

  it("워커가 거부한 페이지(선언 크기와 다른 파일 등)는 누락이 아니라 거부로 센다", async () => {
    const image = new Uint8Array(await renderForm(sample.form));
    const [r] = await measureRegions({
      id: "rej",
      source: "photo",
      tags: [],
      image,
      width: FORM_W + 1,
      height: FORM_H,
      truthBoxes: [{ x: 0, y: 0, w: 10, h: 10 }],
      maskRegions: [{ kind: "manual", x: 500, y: 500, w: 50, h: 50 }],
      templateId: null,
    });
    expect(r).toMatchObject({ workerOk: false, workerReason: "size_mismatch", miss: false });
  });
});
