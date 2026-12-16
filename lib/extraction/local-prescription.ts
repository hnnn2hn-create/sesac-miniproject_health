import type { Extractor } from "./provider";
import { containsRrn, valueContainsRrn } from "./rrn";
import { extractionSchema } from "./schema";
import { buildFieldRows } from "./validate";

export async function extractLocalPrescription(extractor: Extractor, jpeg: Uint8Array) {
  const { rawText } = await extractor.extract({ pages: [{ page_no: 1, jpeg }], declaredType: "prescription" });
  if (containsRrn(rawText)) throw new Error("identifier_detected");
  const json: unknown = JSON.parse(rawText);
  if (valueContainsRrn(json)) throw new Error("identifier_detected");
  const extraction = extractionSchema.parse(json);
  if (extraction.document_type !== "prescription") throw new Error("wrong_document_type");
  const { rows } = buildFieldRows(extraction);
  if (rows.some((row) => row.source_page !== 1)) throw new Error("invalid_source_page");
  return rows;
}
