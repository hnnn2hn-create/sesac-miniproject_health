import { randomUUID } from "node:crypto";
import { z } from "zod";
import { buildCard } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import type { HealthRecord, Medication } from "@/lib/data/types";
import { createLocalPrescription, isLocalPrescriptionId, isLocalRecordsRequest, readLocalPrescription, readLocalPrescriptionImage, writeLocalPrescription } from "@/lib/data/local-prescriptions";
import { manualFieldGroups, manualRows, parseFieldInput } from "@/lib/extraction/fields";
import { valueContainsRrn } from "@/lib/extraction/rrn";
import { renderCardPdf } from "@/lib/pdf/card-pdf";
import { planFromSubmission } from "@/lib/records/review";
import { MAX_FILE_BYTES } from "@/lib/upload/limits";
import { parsePageUploadForm } from "@/lib/upload/page-meta";
import { checkPage } from "@/lib/worker/mask-check";
import { workerExtractor } from "@/lib/worker/extractor";
import { OLLAMA_DEFAULT_MODEL } from "@/lib/extraction/ollama";
import { extractLocalPrescription } from "@/lib/extraction/local-prescription";

let extracting = false;

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const fail = (code: string, status = 400) => Response.json({ ok: false, code }, { status, headers });
const ok = () => Response.json({ ok: true }, { headers });
const draftSchema = z.object({
  values: z.record(z.string(), z.string().max(1000)),
  items: z.number().int().min(1).max(30),
  source_page: z.literal(1),
});
const confirmSchema = z.object({
  extraction_id: z.string(),
  edits: z.record(z.string(), z.string().max(1000)),
  checked: z.array(z.string()).max(200),
  line_choices: z.record(z.string(), z.null()).default({}),
  merge_decisions: z.record(z.string(), z.enum(["use_existing", "use_new", "separate"])),
  department_code: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  if (!isLocalRecordsRequest(request.headers.get("host"))) return fail("not_found", 404);
  if (request.headers.get("origin") !== "http://127.0.0.1:3210") return fail("forbidden", 403);
  const params = new URL(request.url).searchParams;
  const action = params.get("action");
  if (action === "upload") {
    const id = params.get("id") ?? "";
    if (!isLocalPrescriptionId(id)) return fail("invalid_input");
    if (Number(request.headers.get("content-length")) > MAX_FILE_BYTES + 64 * 1024) return fail("file_check_failed", 413);
    const form = await request.formData().catch(() => null);
    const parsed = form && parsePageUploadForm(form);
    if (!parsed?.ok || !parsed.meta.maskConfirmed || parsed.file.size > MAX_FILE_BYTES) return fail("mask_check_failed");
    const { meta } = parsed;
    const jpeg = new Uint8Array(await parsed.file.arrayBuffer());
    const result = await checkPage(jpeg, {
      page_no: 1, mask_regions: meta.regions, template_id: meta.templateId,
      no_identifier_confirmed: meta.noIdentifierConfirmed, width_px: meta.width, height_px: meta.height,
    }, 1);
    if (!result.ok) return fail(result.code);
    try {
      return Response.json({ ok: true, id: createLocalPrescription(id, jpeg) }, { status: 201, headers });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return fail("invalid", 409);
      throw error;
    }
  }

  const record = readLocalPrescription(params.get("id") ?? "");
  if (!record) return fail("not_found", 404);
  if (record.confirmed) return action === "confirm" ? ok() : fail("invalid", 409);
  if (action === "extract") {
    if (extracting) return fail("busy", 409);
    extracting = true;
    try {
      const jpeg = readLocalPrescriptionImage(record.id);
      if (!jpeg) return fail("not_found", 404);
      const extractor = workerExtractor({ ...process.env, OLLAMA_MODEL: process.env.OLLAMA_MODEL || OLLAMA_DEFAULT_MODEL });
      const rows = await extractLocalPrescription(extractor, jpeg);
      const latest = readLocalPrescription(record.id);
      if (!latest || latest.confirmed || latest.draft?.id !== record.draft?.id) return fail("record_changed", 409);
      writeLocalPrescription({ ...latest, draft: { id: randomUUID(), rows, source: "ollama" } });
      return ok();
    } catch {
      return fail("local_extraction_failed", 422);
    } finally {
      extracting = false;
    }
  }
  const input = await request.json().catch(() => null);
  // 본문을 읽는 동안 다른 요청에서 확정되거나 입력이 바뀌었는지 다시 확인한다.
  const current = readLocalPrescription(record.id);
  if (!current || current.confirmed) return action === "confirm" && current?.confirmed ? ok() : fail("invalid", 409);
  if (action === "draft") {
    const parsed = draftSchema.safeParse(input);
    if (!parsed.success) return fail("invalid_input");
    const { values, items } = parsed.data;
    const { primary, more } = manualFieldGroups("prescription", items);
    const safeValues: Record<string, unknown> = {};
    for (const path of [...primary, ...more]) {
      if (!Object.hasOwn(values, path)) continue;
      const field = parseFieldInput(path, values[path]);
      if (!field.ok || valueContainsRrn(field.value)) return fail("invalid_input");
      safeValues[path] = field.value;
    }
    const rows = manualRows("prescription", safeValues, items, 1);
    if (!rows) return fail("invalid_input");
    writeLocalPrescription({ ...current, draft: { id: randomUUID(), rows } });
    return ok();
  }
  if (action === "confirm") {
    const parsed = confirmSchema.safeParse(input);
    if (!parsed.success || !current.draft || parsed.data.extraction_id !== current.draft.id) return fail("invalid_input");
    const now = new Date();
    const result = planFromSubmission({
      documentType: "prescription", rows: current.draft.rows, medications: [], visits: [], now, titles: ko.demo.records.titles,
    }, parsed.data);
    if (!result.ok) return fail(result.code);
    if (valueContainsRrn(result.values)) return fail("invalid_input");
    writeLocalPrescription({ ...current, confirmed: { at: now.toISOString(), plan: result.plan } });
    return ok();
  }
  return fail("not_found", 404);
}

export async function GET(request: Request) {
  if (!isLocalRecordsRequest(request.headers.get("host"))) return fail("not_found", 404);
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  if (params.get("file") === "image") {
    const jpeg = readLocalPrescriptionImage(id);
    return jpeg ? new Response(new Uint8Array(jpeg), { headers: { ...headers, "Content-Type": "image/jpeg" } })
      : fail("not_found", 404);
  }
  const record = readLocalPrescription(id);
  if (params.get("file") !== "pdf" || !record?.confirmed) return fail("not_found", 404);
  const { plan, at } = record.confirmed;
  const records: HealthRecord[] = plan.records.map((row) => ({
    ...row, id: String(row.key), profile_id: "local", institution_name: row.institution_name ?? "",
    source_document_id: id, user_confirmed: true,
  }));
  const medications: Medication[] = plan.medications.map((operation, index) => ({
    ...operation.line, id: String(index), profile_id: "local", source_kind: "document",
    source_record_ids: [String(operation.line.record_key)], status_confirmed_at: at,
  }));
  const card = buildCard({ records, medications, selfReports: [], symptoms: [] }, new Date());
  const pdf = await renderCardPdf({ ...card, subject: { display_name: "나의 처방 기록" } });
  const disposition = params.get("preview") === "1" ? "inline" : "attachment";
  return new Response(new Uint8Array(pdf), { headers: {
    ...headers, "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename="health-summary.pdf"`,
  } });
}
