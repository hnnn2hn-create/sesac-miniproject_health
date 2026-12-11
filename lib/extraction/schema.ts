// 추출 결과 형식(PRD 부록 A, `$id` health-assistant/extraction/1.3.0). 코드의 zod 스키마가 원본이다(SV-5).
// 실제 LLM 추출(S2-1)과 가짜 추출(lib/extraction/fake.ts)이 모두 이 스키마를 통과해야 한다.
import { z } from "zod";

export const EXTRACTION_SCHEMA_ID = "health-assistant/extraction/1.3.0";
export const EXTRACTION_SCHEMA_VERSION = "1.3.0";

export const absentReason = z.enum(["not_on_document", "unreadable", "masked", "not_extracted"]);

const source = z.object({
  page: z.number().int().min(1),
  bbox: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]).nullable(),
});

/** 필드 하나: value, confidence(0~1, 참고용), source{page, bbox}, 값이 없으면 absent_reason. */
export function field<T extends z.ZodType>(value: T) {
  return z
    .object({
      value: value.nullable(),
      confidence: z.number().min(0).max(1),
      source,
      absent_reason: absentReason.optional(),
    })
    .strict()
    .refine((f: { value?: unknown; absent_reason?: string }) => f.value !== null || f.absent_reason !== undefined, {
      error: "값이 없으면 absent_reason이 있어야 한다",
      path: ["absent_reason"],
    });
}

const date = z.iso.date();
const text = z.string();
const money = z.number().int();

const prescriptionItem = z
  .object({
    drug_name: field(text),
    dose_per_time: field(z.number()),
    dose_unit: field(text),
    times_per_day: field(z.number().int()),
    total_days: field(z.number().int()),
    instructions: field(text),
  })
  .strict();

const prescriptionFields = z
  .object({
    prescribed_on: field(date),
    diagnosis_code: field(text),
    department: field(text),
    items: z.array(prescriptionItem).min(1),
  })
  .strict();

const pharmacyReceiptFields = z
  .object({
    dispensed_on: field(date),
    items: z
      .array(z.object({ drug_name: field(text), instructions: field(text), total_days: field(z.number().int()) }).strict())
      .min(1),
  })
  .strict();

const medicalReceiptFields = z
  .object({
    visit_start: field(date),
    visit_end: field(date).optional(),
    department: field(text).optional(),
    patient_category: field(text).optional(),
    amounts: z
      .object({ covered_patient_share: field(money), non_covered: field(money), total_paid: field(money) })
      .strict()
      .optional(),
  })
  .strict();

const itemizedBillFields = z
  .object({
    lines: z
      .array(
        z
          .object({
            item_name: field(text),
            code: field(text),
            unit_price: field(money),
            count: field(z.number()),
            days: field(z.number().int()),
            amount: field(money),
            performed_on: field(date),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const diagnosisCertificateFields = z
  .object({
    diagnosis_name: field(text),
    diagnosed_on: field(date),
    diagnosis_code: field(text).optional(),
    onset_on: field(date).optional(),
    opinion: field(text).optional(),
    department: field(text).optional(),
  })
  .strict();

const common = {
  schema_version: z.literal(EXTRACTION_SCHEMA_VERSION),
  document_type_confidence: z.number().min(0).max(1),
  issued_at: field(date),
  institution: field(text),
  /** Q-32 결론 전에는 추출하지 않는다(V-07): value null, absent_reason not_extracted. */
  patient_name: field(text),
  user_confirmed: z.boolean(),
};

export const extractionSchema = z.discriminatedUnion("document_type", [
  z.object({ ...common, document_type: z.literal("prescription"), fields: prescriptionFields }).strict(),
  z.object({ ...common, document_type: z.literal("pharmacy_receipt"), fields: pharmacyReceiptFields }).strict(),
  z.object({ ...common, document_type: z.literal("medical_receipt"), fields: medicalReceiptFields }).strict(),
  z.object({ ...common, document_type: z.literal("itemized_bill"), fields: itemizedBillFields }).strict(),
  z.object({ ...common, document_type: z.literal("diagnosis_certificate"), fields: diagnosisCertificateFields }).strict(),
]);

export type Extraction = z.infer<typeof extractionSchema>;
export type ExtractableDocumentType = Extraction["document_type"];
export const EXTRACTABLE_TYPES = [
  "prescription",
  "pharmacy_receipt",
  "medical_receipt",
  "itemized_bill",
  "diagnosis_certificate",
] as const satisfies readonly ExtractableDocumentType[];
