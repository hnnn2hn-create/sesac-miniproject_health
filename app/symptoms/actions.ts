"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import type { NoticeCode } from "@/lib/copy/ko";
import { readProfileContext } from "@/lib/data/home";
import { isValidDate, kstDate } from "@/lib/date/kst";
import { valueContainsRrn } from "@/lib/extraction/rrn";

type NotesPath = "/symptoms" | "/self-reports";
const CATEGORIES = new Set(["allergy", "past_history", "surgery_history", "other"]);
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function text(form: FormData, field: string): string {
  const value = form.get(field);
  return typeof value === "string" ? value.trim() : "";
}

function result(path: NotesPath, notice: NoticeCode, error?: { code: string } | null): never {
  const code = !error ? notice : error.code === "42501" ? "forbidden" : error.code === "P0001" ? "notes_consent_required" : "invalid";
  revalidatePath(path);
  revalidatePath("/card");
  redirect(path + "?notice=" + code);
}

async function editableProfile(path: NotesPath, form: FormData) {
  const ctx = await readProfileContext();
  if (!ctx) redirect(START_PATH);
  if (!ctx.selected) redirect(HOME_PATH);
  if (!ctx.selected.can_edit || text(form, "profileId") !== ctx.selected.profile.id) result(path, "forbidden");
  return { supabase: ctx.supabase, profile: ctx.selected.profile };
}

export async function addSymptomAction(form: FormData) {
  const path = "/symptoms";
  const { supabase, profile } = await editableProfile(path, form);
  const part = text(form, "body_part");
  const severityInput = text(form, "severity");
  const severity = Number(severityInput);
  const today = kstDate(new Date());
  const startedOn = text(form, "started_on") || today;
  const note = text(form, "note");
  if (!part || part.length > 40 || !/^([0-9]|10)$/.test(severityInput) ||
      !isValidDate(startedOn) || startedOn > today || note.length > 1000 || valueContainsRrn([part, note])) {
    result(path, "invalid");
  }
  const { error } = await supabase.from("symptoms").insert({
    profile_id: profile.id, body_part: part, severity, started_on: startedOn,
    note, include_in_card: form.get("include_in_card") === "on",
  });
  result(path, "symptom_saved", error);
}

export async function addSelfReportAction(form: FormData) {
  const path = "/self-reports";
  const { supabase, profile } = await editableProfile(path, form);
  const category = text(form, "category");
  const content = text(form, "content");
  if (!CATEGORIES.has(category) || !content || content.length > 500 || valueContainsRrn(content)) result(path, "invalid");

  const { error } = await supabase.from("self_reports").insert({
    profile_id: profile.id, category, content, include_in_card: form.get("include_in_card") === "on",
  });
  result(path, "self_report_saved", error);
}

async function toggleCardItem(path: NotesPath, table: "symptoms" | "self_reports", form: FormData) {
  const { supabase, profile } = await editableProfile(path, form);
  const id = text(form, "id");
  const selection = form.get("include");
  if (!UUID.test(id) || (selection !== "1" && selection !== "0")) result(path, "invalid");
  const include = selection === "1";
  if (include) {
    if (!profile.account_user_id) result(path, "notes_consent_required");
    const { data, error } = await supabase.from("consents").select("id")
      .eq("profile_id", profile.id).eq("granted_by_user_id", profile.account_user_id)
      .eq("type", "sensitive").is("withdrawn_at", null).limit(1);
    if (error || !data?.length) result(path, "notes_consent_required");
  }
  const { data, error } = await supabase.from(table).update({ include_in_card: include })
    .eq("id", id).eq("profile_id", profile.id).select("id").maybeSingle();
  result(path, data ? (include ? "card_included" : "card_excluded") : "forbidden", error);
}

export async function toggleSymptomCardAction(form: FormData) {
  await toggleCardItem("/symptoms", "symptoms", form);
}

export async function toggleSelfReportCardAction(form: FormData) {
  await toggleCardItem("/self-reports", "self_reports", form);
}
