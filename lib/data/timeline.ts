import "server-only";
import type { HealthDocument, HealthRecord, Medication, RecordDetail, TimelineData } from "@/lib/data/types";
import type { getCurrentClaims } from "@/lib/supabase/server";

export const TIMELINE_PATH = "/timeline";
export const RECORD_UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type Client = Awaited<ReturnType<typeof getCurrentClaims>>["supabase"];

export async function readTimeline(client: Client, profileId: string): Promise<TimelineData> {
  const [records, pending] = await Promise.all([
    client.from("records").select("*").eq("profile_id", profileId).order("occurred_on", { ascending: false }),
    client.from("documents").select("*").eq("profile_id", profileId)
      .or("status.in.(needs_review,manual),and(status.eq.failed,failure_code.eq.extract_failed)")
      .order("created_at", { ascending: false }),
  ]);
  if (records.error || pending.error) throw new Error("timeline_unavailable");
  return { records: (records.data ?? []) as HealthRecord[], pending: (pending.data ?? []) as HealthDocument[] };
}

export async function readTimelineRecord(client: Client, recordId: string): Promise<RecordDetail | null> {
  if (!RECORD_UUID.test(recordId)) return null;
  const row = await client.from("records").select("*").eq("id", recordId).maybeSingle();
  if (row.error || !row.data) return null;
  const record = row.data as HealthRecord;
  const sourceId = record.source_document_id;
  const [meds, source, pages] = await Promise.all([
    client.from("medications").select("*").eq("profile_id", record.profile_id).contains("source_record_ids", [record.id]),
    sourceId ? client.from("documents").select("*").eq("id", sourceId).maybeSingle() : null,
    sourceId ? client.from("document_pages").select("id,page_no").eq("document_id", sourceId)
      .is("hidden_at", null).not("masked_at", "is", null).order("page_no") : null,
  ]);
  if (meds.error || source?.error || pages?.error) throw new Error("timeline_detail_unavailable");
  return {
    record, document: (source?.data ?? null) as HealthDocument | null,
    medications: (meds.data ?? []) as Medication[], pages: pages?.data ?? [],
  };
}
