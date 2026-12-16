import { describe, expect, it, vi } from "vitest";
import { fakeExtract } from "@/lib/extraction/fake";
import { extractLocalPrescription } from "@/lib/extraction/local-prescription";

function extractor(raw: unknown) {
  return {
    provider: "ollama", modelId: "local-test", promptVersion: "test",
    extract: vi.fn(async () => ({ rawText: JSON.stringify(raw), usage: { input_tokens: 0, output_tokens: 0 } })),
  };
}

describe("로컬 처방전 자동 추출", () => {
  it("가린 한 페이지를 읽고 기존 확인 화면의 필드로 변환한다", async () => {
    const result = fakeExtract("prescription");
    const local = extractor(result);
    const jpeg = new Uint8Array([255, 216, 255]);
    const rows = await extractLocalPrescription(local, jpeg);
    expect(local.extract).toHaveBeenCalledWith({ pages: [{ page_no: 1, jpeg }], declaredType: "prescription" });
    expect(rows.find((row) => row.field_path === "items[0].drug_name")?.value_json).toBe(result.fields.items[0].drug_name.value);
    expect(rows.every((row) => row.source_page === 1)).toBe(true);
  });

  it("식별번호·다른 서류·다른 페이지 출처·잘못된 형식은 저장 전에 거부한다", async () => {
    const prescription = fakeExtract("prescription");
    const otherPage = structuredClone(prescription);
    otherPage.fields.items[0].drug_name.source.page = 2;
    for (const raw of [
      { ...prescription, institution: { ...prescription.institution, value: "900101-1234567" } },
      fakeExtract("medical_receipt"), otherPage, { invalid: true },
    ]) {
      await expect(extractLocalPrescription(extractor(raw), new Uint8Array())).rejects.toThrow();
    }
  });
});
