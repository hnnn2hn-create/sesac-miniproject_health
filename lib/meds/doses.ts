// 예정 시각 생성(PRD F-05-R3)과 재확인 판정(F-05-R4·R7)의 결정적 순수 함수.
// DB 함수(private.generate_doses, supabase/migrations/20261220120000_s4_1_med_schedule.sql)와 같은 규칙이다:
//   ① 투약 기간: course_start ~ expected_end_date(= course_start + total_days − 1, null이면 끝 없음)
//   ② dose는 max(course_start 00:00 KST, 확인 시각) 이후 슬롯만(늦게 올린 처방이 과거 "놓침"이 되지 않게)
//   ③ 확인 날(KST)부터 30일치까지만. 나머지는 예약 작업(extend_doses)이 매일 채운다.
// 날짜는 모두 Asia/Seoul 기준이다(AC-F05-8).
import { addDays, daysBetween, kstDate, kstTimestamp } from "@/lib/date/kst";
import type { Medication, MedicationStatus } from "@/lib/data/types";

/** 한 번에 만드는 날 수(확인 날 포함). */
export const DOSE_HORIZON_DAYS = 30;
/** F-05-R7 주기 재확인 경계(경과일 30 이상). */
export const RECHECK_DAYS = 30;

export type PlannedDose = { date: string; time: string; scheduled_at: string };

export type DosePlanInput = {
  course_start: string;
  expected_end_date: string | null;
  /** KST "HH:MM". */
  times: readonly string[];
};

/** 확인 시각 now에 만들 dose(날짜·시각 순). 종료 예정일이 오늘(KST)보다 앞이면 빈 배열(그 약은 ended). */
export function planDoses(input: DosePlanInput, now: Date): PlannedDose[] {
  const today = kstDate(now);
  if (input.expected_end_date !== null && input.expected_end_date < today) return [];
  const first = input.course_start > today ? input.course_start : today;
  const horizonEnd = addDays(today, DOSE_HORIZON_DAYS - 1);
  const last = input.expected_end_date !== null && input.expected_end_date < horizonEnd ? input.expected_end_date : horizonEnd;
  const times = [...input.times].sort();
  const out: PlannedDose[] = [];
  for (let d = 0; d <= daysBetween(first, last); d += 1) {
    const date = addDays(first, d);
    for (const time of times) {
      const scheduled_at = kstTimestamp(date, time);
      if (Date.parse(scheduled_at) >= now.getTime()) out.push({ date, time, scheduled_at });
    }
  }
  return out;
}

/** F-05-R3: 확정할 때 종료 예정일이 오늘(KST)보다 앞이면 dose 없이 ended. */
export function isPastCourse(med: Pick<Medication, "expected_end_date">, today: string): boolean {
  return med.expected_end_date !== null && med.expected_end_date < today;
}

export type RecheckReason =
  /** F-05-R4: 종료 예정일이 지났거나(저장된 status를 기다리지 않음) 예약 작업이 unknown으로 맞춘 약 */
  | "past_end"
  /** F-05-R7: 확인한 지 30일 이상 지난 active 약 */
  | "periodic";

type RecheckInput = Pick<Medication, "status" | "expected_end_date"> & { status_confirmed_at?: string | null };

/** "아직 복용 중인가요?"를 물어야 하는 약인지(오늘 KST 기준). 아니면 null. */
export function recheckReason(med: RecheckInput, today: string): RecheckReason | null {
  if (med.status === "unknown") return "past_end";
  if (med.status !== "active") return null;
  if (isPastCourse(med, today)) return "past_end";
  if (med.status_confirmed_at && daysBetween(kstDate(new Date(med.status_confirmed_at)), today) >= RECHECK_DAYS) return "periodic";
  return null;
}

/** F-04-R1 "복용 중": active이고, 종료 예정일이 오늘 이후(또는 없음)이고, 재확인 대기가 아닌 약. */
export function isTakingNow(med: RecheckInput, today: string): boolean {
  return med.status === "active" && recheckReason(med, today) === null;
}

/** 일정 단계: 미리보기 확인 전(pending) · 정시 일정 · 필요할 때(PRN) · 일정을 만들 수 없음(closed). */
export type ScheduleStage = "pending" | "scheduled" | "prn" | "closed";

export function scheduleStage(
  med: Pick<Medication, "is_prn" | "expected_end_date"> & { status: MedicationStatus },
  scheduleCount: number,
  today: string,
): ScheduleStage {
  if (med.is_prn) return "prn";
  if (scheduleCount > 0) return "scheduled";
  if (med.status !== "active" || isPastCourse(med, today)) return "closed";
  return "pending";
}

/** F-05-R6 놓침 기준: 예정 시각 + 2시간. */
export const MISSED_AFTER_MS = 2 * 3_600_000;
/** 체크는 예정 시각 2시간 전부터(S4-2, DB TR-7과 같음). */
export const CHECK_AHEAD_MS = 2 * 3_600_000;
/** F-05-R3a 취소: 체크한 본인이 taken_at부터 30분 안. */
export const CANCEL_WINDOW_MS = 30 * 60_000;

/** 오늘의 복약 표시 상태(F-05-R6). 저장하지 않고 조회 때 계산한다. */
export type DoseState = "done" | "missed" | "scheduled";

/** 취소되지 않은 체크가 있으면 완료, 없고 예정 + 2시간이 지났으면 놓침, 그 밖에는 예정. */
export function doseState(scheduledAt: string, hasActiveLog: boolean, now: Date): DoseState {
  if (hasActiveLog) return "done";
  return now.getTime() >= Date.parse(scheduledAt) + MISSED_AFTER_MS ? "missed" : "scheduled";
}

/** 지금 체크할 수 있는 시각인지(예정 2시간 전부터). */
export function isCheckOpen(scheduledAt: string, now: Date): boolean {
  return Date.parse(scheduledAt) <= now.getTime() + CHECK_AHEAD_MS;
}

/** 이 체크를 지금 사용자가 취소할 수 있는지(본인, 30분 안, 아직 취소 전). */
export function canCancelLog(log: { checked_by: string; taken_at: string; canceled_at: string | null }, userId: string, now: Date): boolean {
  return log.canceled_at === null && log.checked_by === userId && now.getTime() - Date.parse(log.taken_at) <= CANCEL_WINDOW_MS;
}
