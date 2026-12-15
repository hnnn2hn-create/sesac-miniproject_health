"use server";
// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 화면의 동작: 프로필 전환, 복약 체크·취소, 증상 메모 저장.
// 권한 검사는 저장소가 다시 한다(보기 전용이면 forbidden). 결과는 ?notice=로 화면에 알린다.
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DataAccessError } from "@/lib/data";
import { kstDate } from "@/lib/date/kst";
import { PROFILE_COOKIE, loadDemo, requireDemo } from "@/lib/demo/session";
import { normalizeScheduleTimes, parseRegimen } from "@/lib/meds/regimen";
import type { NoticeCode } from "@/lib/copy/ko";

function backPath(formData: FormData, fallback: string): string {
  const back = formData.get("back");
  // 같은 사이트 안의 경로만 허용한다(//다른사이트 같은 열린 리다이렉트 방지).
  return typeof back === "string" && back.startsWith("/") && !back.startsWith("//") ? back : fallback;
}

function withNotice(path: string, notice: NoticeCode): string {
  const url = new URL(path, "http://local");
  url.searchParams.set("notice", notice);
  return `${url.pathname}${url.search}`;
}

function noticeFor(e: unknown): NoticeCode {
  if (e instanceof DataAccessError) return e.code;
  throw e;
}

async function context() {
  const ctx = await loadDemo();
  if (!ctx) redirect("/home");
  return ctx;
}

export async function switchProfileAction(formData: FormData): Promise<void> {
  requireDemo();
  const ctx = await context();
  const id = formData.get("profileId");
  const target = ctx.profiles.find((p) => p.profile.id === id);
  if (target) {
    (await cookies()).set(PROFILE_COOKIE, target.profile.id, { path: "/", httpOnly: true, sameSite: "lax" });
  }
  revalidatePath("/", "layout");
  redirect(backPath(formData, "/home"));
}

export async function checkDoseAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "checked";
  try {
    await ctx.repo.checkDose(String(formData.get("doseId") ?? ""));
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice(backPath(formData, "/meds"), notice));
}

export async function cancelDoseAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "canceled";
  try {
    await ctx.repo.cancelDoseLog(String(formData.get("logId") ?? ""));
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice(backPath(formData, "/meds"), notice));
}

export async function addSymptomAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "symptom_saved";
  try {
    const startedOn = String(formData.get("started_on") ?? "");
    await ctx.repo.addSymptom(ctx.selected.profile.id, {
      body_part: String(formData.get("body_part") ?? "").trim().slice(0, 40),
      severity: Number(formData.get("severity")),
      started_on: /^\d{4}-\d{2}-\d{2}$/.test(startedOn) ? startedOn : kstDate(new Date()),
      note: String(formData.get("note") ?? "").slice(0, 1000),
      include_in_card: formData.get("include_in_card") === "on",
    });
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice("/symptoms", notice));
}

/** 증상 메모 카드 포함 켜고 끄기(F-02-R2). 권한은 저장소가 다시 검사한다. */
export async function toggleSymptomCardAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const include = formData.get("include") === "1";
  let notice: NoticeCode = include ? "card_included" : "card_excluded";
  try {
    await ctx.repo.setSymptomInCard(String(formData.get("id") ?? ""), include);
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice("/symptoms", notice));
}

/** 알레르기·과거력 자가 보고 저장(F-04 D블록). */
export async function addSelfReportAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "self_report_saved";
  try {
    const category = String(formData.get("category") ?? "");
    await ctx.repo.addSelfReport(ctx.selected.profile.id, {
      category: category as "allergy",
      content: String(formData.get("content") ?? "").slice(0, 500),
      include_in_card: formData.get("include_in_card") === "on",
    });
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice("/self-reports", notice));
}

export async function toggleSelfReportCardAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const include = formData.get("include") === "1";
  let notice: NoticeCode = include ? "card_included" : "card_excluded";
  try {
    await ctx.repo.setSelfReportInCard(String(formData.get("id") ?? ""), include);
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice("/self-reports", notice));
}

/**
 * 일정 미리보기 확인·시각 바꾸기(F-05-R1·R3). PRN 여부는 화면 값을 믿지 않고 서버가 M-06 파서로 다시 정한다(F-05-R2).
 * 권한·시각 형식·종료 판정은 저장소(DB: set_medication_schedule)가 다시 검사한다.
 */
export async function setMedicationScheduleAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const id = String(formData.get("medicationId") ?? "");
  let notice: NoticeCode = "schedule_set";
  try {
    const { medication } = await ctx.repo.getMedication(id);
    const isPrn = medication.is_prn || parseRegimen(medication).kind === "prn";
    const times = isPrn ? [] : (normalizeScheduleTimes(formData.getAll("time")) ?? []);
    await ctx.repo.setMedicationSchedule(id, times, isPrn);
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice(`/meds/${encodeURIComponent(id)}`, notice));
}

/** 필요할 때 먹는 약(PRN)의 복용 수동 기록(F-05-R2, AC-F05-14). */
export async function logPrnDoseAction(formData: FormData): Promise<void> {
  const ctx = await context();
  const id = String(formData.get("medicationId") ?? "");
  let notice: NoticeCode = "prn_logged";
  try {
    await ctx.repo.logPrnDose(id);
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice(`/meds/${encodeURIComponent(id)}`, notice));
}

/** 미분류 기록의 진료과 지정(DEP-5, F-03). 권한·기준표 코드·미분류 여부는 저장소(DB: set_record_department)가 다시 검사한다. */
export async function setRecordDepartmentAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "department_set";
  try {
    await ctx.repo.setRecordDepartment(String(formData.get("recordId") ?? ""), String(formData.get("department") ?? ""));
  } catch (e) {
    notice = noticeFor(e);
  }
  revalidatePath("/", "layout");
  redirect(withNotice(backPath(formData, "/timeline"), notice));
}
