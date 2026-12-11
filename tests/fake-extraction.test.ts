// UI-1: 가짜 추출 결과가 부록 A 1.3.0 스키마를 통과하는지, 검증 실패 필드가 들어 있는지.
import { describe, expect, it } from "vitest";
import { FAKE_ATTENTION, fakeExtract } from "@/lib/extraction/fake";
import { EXTRACTABLE_TYPES, extractionSchema } from "@/lib/extraction/schema";

function at(obj: unknown, path: string): { value: unknown; confidence: number } {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], obj) as { value: unknown; confidence: number };
}

describe("UI-1 가짜 추출 모듈", () => {
  it.each(EXTRACTABLE_TYPES)("%s 결과가 부록 A 스키마(1.3.0)를 통과한다", (type) => {
    const result = extractionSchema.safeParse(fakeExtract(type));
    expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true);
    expect(fakeExtract(type).document_type).toBe(type);
  });

  it("환자 이름은 추출하지 않는다(V-07, Q-32 결론 전)", () => {
    for (const type of EXTRACTABLE_TYPES) {
      expect(fakeExtract(type).patient_name).toMatchObject({ value: null, absent_reason: "not_extracted" });
    }
  });

  it("검증 실패용 필드가 실제로 규칙에 걸리는 값이다(PRD 8.10)", () => {
    const rx = fakeExtract("prescription");
    expect(at(rx.fields, "items[1].total_days").value).toBeGreaterThan(180); // V-02
    const tpd = at(rx.fields, "items[2].times_per_day").value as number;
    expect(tpd < 1 || tpd > 6).toBe(true); // V-02
    expect(at(fakeExtract("pharmacy_receipt").fields, "items[1].drug_name").value).toBe(""); // V-03
    const amounts = fakeExtract("medical_receipt").fields.amounts!;
    expect(Math.abs(amounts.covered_patient_share.value! + amounts.non_covered.value! - amounts.total_paid.value!)).toBeGreaterThan(10); // V-04
    const line = fakeExtract("itemized_bill").fields.lines[1];
    expect(line.unit_price.value! * line.count.value! * line.days.value!).not.toBe(line.amount.value); // V-05
    expect(at(fakeExtract("diagnosis_certificate").fields, "onset_on").value! < "1900-01-01").toBe(true); // V-01
    for (const type of EXTRACTABLE_TYPES) {
      for (const { path } of FAKE_ATTENTION[type]) expect(at(fakeExtract(type).fields, path)).toBeDefined();
    }
  });

  it("호출마다 새 복사본을 돌려준다", () => {
    const a = fakeExtract("prescription");
    a.fields.items[0].drug_name.value = "바뀜";
    expect(fakeExtract("prescription").fields.items[0].drug_name.value).not.toBe("바뀜");
  });

  it("스키마는 값이 없는데 absent_reason도 없는 필드를 거부한다", () => {
    const bad = fakeExtract("prescription") as unknown as { fields: { diagnosis_code: Record<string, unknown> } };
    delete bad.fields.diagnosis_code.absent_reason;
    expect(extractionSchema.safeParse(bad).success).toBe(false);
  });
});
