import "server-only";
import type { DemoExtraction, DemoExtractionField, HealthDocument, HealthRecord, Medication, ReviewData } from "@/lib/data/types";
import { readAccessibleProfiles } from "@/lib/data/home";
import { getCurrentClaims } from "@/lib/supabase/server";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function readDocumentContext(id: string) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims || !uuid.test(id)) return null;
  const { data: row, error } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
  if (error || !row) return null;
  const document = row as HealthDocument;
  const profiles = await readAccessibleProfiles(supabase, claims.sub);
  const selected = profiles.find(p => p.profile.id === document.profile_id);
  if (!selected) return null;

  const [extractions, pages, records, meds, docs] = await Promise.all([
    supabase.from("extractions").select("id").eq("document_id", id).eq("status", "done")
      .order("created_at", { ascending: false }).order("id").limit(1),
    supabase.from("document_pages").select("id,page_no").eq("document_id", id)
      .is("hidden_at", null).not("masked_at", "is", null).order("page_no"),
    supabase.from("records").select("*").eq("profile_id", document.profile_id).eq("user_confirmed", true),
    supabase.from("medications").select("*").eq("profile_id", document.profile_id),
    supabase.from("documents").select("*").eq("profile_id", document.profile_id).eq("status", "confirmed"),
  ]);
  if ([extractions, pages, records, meds, docs].some(result => result.error)) throw new Error("review_load_failed");

  const extraction = (extractions.data?.[0] ?? null) as Pick<DemoExtraction, "id"> | null;
  const fields = extraction
    ? await supabase.from("extraction_fields").select("*").eq("extraction_id", extraction.id)
    : null;
  if (fields?.error) throw new Error("review_fields_load_failed");
  const history = (records.data ?? []) as HealthRecord[];
  const medications = (meds.data ?? []) as Medication[];
  const documents = (docs.data ?? []) as HealthDocument[];
  const prescriptionDocs = new Set(documents.filter(d => d.document_type === "prescription").map(d => d.id));
  const prescriptionRecords = new Set(history.filter(r => r.source_document_id && prescriptionDocs.has(r.source_document_id)).map(r => r.id));
  const review: Omit<ReviewData, "extraction"> & { extraction: Pick<DemoExtraction, "id"> | null } = {
    document, extraction, can_edit: selected.can_edit, pages: pages.data ?? [], records: history, medications,
    fields: (fields?.data ?? []) as DemoExtractionField[],
    prescription_backed: Object.fromEntries(medications.map(m => [m.id, m.source_record_ids.some(id => prescriptionRecords.has(id))])),
  };
  return { supabase, profiles, selected, review, documents };
}
