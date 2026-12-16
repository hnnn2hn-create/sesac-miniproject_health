"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { START_PATH } from "@/lib/auth/routes";
import { RECORD_UUID } from "@/lib/data/timeline";
import type { DataErrorCode } from "@/lib/data/repository";
import { isAssignableDepartment, parseTimelineFilter, timelineQuery } from "@/lib/records/timeline";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function assignTimelineDepartment(form: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  const id = form.get("recordId");
  const department = form.get("department");
  const back = form.get("back");
  const requested = typeof back === "string" && back.startsWith("/timeline?") ? back.slice(10) : "";
  const params = new URLSearchParams(timelineQuery(parseTimelineFilter(Object.fromEntries(new URLSearchParams(requested)))));
  if (typeof id !== "string" || !RECORD_UUID.test(id) || !isAssignableDepartment(department)) {
    params.set("notice", "invalid");
  } else {
    const { error } = await supabase.rpc("set_record_department", { p_record_id: id, p_department_code: department });
    if (error) params.set("notice", error.code === "42501" ? "forbidden" : "invalid");
    revalidatePath("/timeline");
  }
  redirect("/timeline" + (params.size ? "?" + params.toString() : ""));
}

export async function reportTimelinePage(pageId: string, kind: string): Promise<"reported" | DataErrorCode> {
  if (!RECORD_UUID.test(pageId) || (kind !== "masking_miss" && kind !== "extraction_error")) return "invalid";
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return "forbidden";
  const { data: page, error } = await supabase.from("document_pages").select("document_id,page_no")
    .eq("id", pageId).is("hidden_at", null).not("masked_at", "is", null).maybeSingle();
  if (error || !page) return "not_found";
  const { error: reportError } = await supabase.rpc("report_issue", {
    p_document_id: page.document_id, p_page_no: page.page_no, p_kind: kind,
  });
  if (reportError) return reportError.code === "42501" ? "forbidden" : "invalid";
  revalidatePath("/timeline");
  return "reported";
}
