"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { START_PATH } from "@/lib/auth/routes";
import type { NoticeCode } from "@/lib/copy/ko";
import { normalizeScheduleTimes } from "@/lib/meds/regimen";
import { getCurrentClaims } from "@/lib/supabase/server";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function idFrom(form: FormData, field: string) {
  const id = form.get(field);
  return typeof id === "string" && uuid.test(id) ? id : null;
}

async function context() {
  const ctx = await getCurrentClaims();
  if (!ctx.claims) redirect(START_PATH);
  return { ...ctx, claims: ctx.claims };
}

function done(path: string, notice: NoticeCode, error?: { code: string } | null): never {
  const result = !error ? notice : error.code === "42501" ? "forbidden" : error.code === "23505" ? "already_checked" : "invalid";
  revalidatePath("/home");
  revalidatePath("/meds", "page");
  if (path !== "/meds") revalidatePath(path);
  redirect(path + "?notice=" + result);
}

export async function checkDoseAction(form: FormData) {
  const { supabase } = await context();
  const id = idFrom(form, "doseId");
  if (!id) done("/meds", "invalid");
  const { data, error } = await supabase.from("medication_doses").select("medication_id").eq("id", id).maybeSingle();
  if (error || !data) done("/meds", "forbidden");
  const result = await supabase.from("medication_logs").insert({ medication_id: data.medication_id, dose_id: id });
  done("/meds", "checked", result.error);
}

export async function cancelDoseAction(form: FormData) {
  const { supabase, claims } = await context();
  const id = idFrom(form, "logId");
  if (!id) done("/meds", "invalid");
  const { data, error } = await supabase.from("medication_logs").update({ canceled_at: new Date().toISOString() })
    .eq("id", id).eq("checked_by", claims.sub).is("canceled_at", null).select("id").maybeSingle();
  done("/meds", data ? "canceled" : "forbidden", error);
}

export async function answerRecheckAction(form: FormData) {
  const { supabase } = await context();
  const id = idFrom(form, "medicationId");
  const value = form.get("answer");
  if (!id || (value !== "yes" && value !== "no")) done("/meds", "invalid");
  const stillTaking = value === "yes";
  const { error } = await supabase.rpc("answer_medication_recheck", { p_medication_id: id, p_still_taking: stillTaking });
  done("/meds", stillTaking ? "recheck_yes" : "recheck_no", error);
}

export async function setMedicationScheduleAction(form: FormData) {
  const { supabase } = await context();
  const id = idFrom(form, "medicationId");
  if (!id) done("/meds", "invalid");
  const path = "/meds/" + id;
  const { data } = await supabase.from("medications").select("is_prn").eq("id", id).maybeSingle();
  if (!data) done(path, "forbidden");
  const times = data.is_prn ? [] : normalizeScheduleTimes(form.getAll("time"));
  if (!times || (!data.is_prn && times.length === 0)) done(path, "invalid");
  const { error } = await supabase.rpc("set_medication_schedule", {
    p_medication_id: id, p_times: times, p_is_prn: data.is_prn,
  });
  done(path, "schedule_set", error);
}

export async function stopMedicationAction(form: FormData) {
  const { supabase } = await context();
  const id = idFrom(form, "medicationId");
  if (!id) done("/meds", "invalid");
  const { error } = await supabase.rpc("stop_medication", { p_medication_id: id });
  done("/meds/" + id, "med_stopped", error);
}

export async function logPrnDoseAction(form: FormData) {
  const { supabase } = await context();
  const id = idFrom(form, "medicationId");
  if (!id) done("/meds", "invalid");
  const { error } = await supabase.from("medication_logs").insert({ medication_id: id, dose_id: null });
  done("/meds/" + id, "prn_logged", error);
}
