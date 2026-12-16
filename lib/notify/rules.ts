// M-09 알림 규칙(PRD F-15-R2~R6, 5.3.5 M-09)의 결정적 순수 함수. 시각은 모두 인자로 받는다(가짜 시계로 테스트).
// ① 복약 알림(dose): 예정 시각에 보낸다. 조용한 시간과 상관없다(F-15-R3: 취침 22:00 복약이 다음 날 아침에 오지 않게).
// ② 미복용 알림(missed_dose): 예정 + 2시간(F-05-R6 놓침 기준)에 취소되지 않은 체크가 없으면 1회.
//    판정 시각이 수신자의 조용한 시간 안이면 조용한 시간이 끝나는 시각에 보낸다.
// ③ 중복 방지 키는 (dose_id, kind, recipient). 같은 키는 DB unique로 1번만 발송 기록을 만든다(F-15-R4).
// 날짜·시각 판단은 Asia/Seoul 기준이다(MVP-SPEC 2절).
import { kstDate, kstTime, kstTimestamp, addDays } from "@/lib/date/kst";
import { ko } from "@/lib/copy/ko";
import { MISSED_AFTER_MS } from "@/lib/meds/doses";

export type NotificationKind = "dose" | "missed_dose";
export const NOTIFICATION_KINDS: readonly NotificationKind[] = ["dose", "missed_dose"];

/** 조용한 시간 기본값(F-15-R3, KST). */
export const DEFAULT_QUIET = { start: "22:00", end: "07:00" } as const;

/** F-15-R2 기본값: 복약 알림 꺼짐, 미복용 알림 켬(보호자가 저장할 때 켜진 채로 보인다). */
export const DEFAULT_ENABLED: Record<NotificationKind, boolean> = { dose: false, missed_dose: true };

/**
 * 보낼 시각에서 이 시간이 지나도록 못 보냈으면(워커 중단 등) 더는 보내지 않는다.
 * 늦은 "복약 시간이에요"는 혼란만 주므로 짧게, 미복용은 조금 길게 둔다.
 */
export const SEND_WINDOW_MS: Record<NotificationKind, number> = { dose: 30 * 60_000, missed_dose: 60 * 60_000 };

/** 워커가 후보를 고를 때 보는 과거 범위(2시간 + 조용한 시간 최대 24시간 + 여유). DB notify_candidates와 같다. */
export const CANDIDATE_LOOKBACK_MS = 36 * 3_600_000;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTimeOfDay = (value: string): boolean => TIME_RE.test(value);

/** KST HH:MM이 조용한 시간 [start, end) 안인지. start = end면 조용한 시간 없음. 자정을 넘는 구간(22:00~07:00)을 지원한다. */
export function isQuietTime(time: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? time >= start && time < end : time >= start || time < end;
}

/** at이 조용한 시간이면 그 조용한 시간이 끝나는 시각(KST), 아니면 at 그대로. */
export function deferPastQuiet(at: Date, start: string, end: string): Date {
  const time = kstTime(at.toISOString());
  if (!isQuietTime(time, start, end)) return at;
  const date = kstDate(at);
  // 자정 전(22:00~23:59)에 걸렸으면 다음 날 끝 시각, 자정 뒤(00:00~06:59) 또는 같은 날 구간이면 오늘 끝 시각
  const endDate = start > end && time >= start ? addDays(date, 1) : date;
  return new Date(kstTimestamp(endDate, end));
}

export type NotifyCandidate = {
  dose_id: string;
  profile_id: string;
  /** 알림 문구에 넣는 프로필 표시 이름(F-15-R6). 약 이름은 받지 않는다. */
  profile_name: string;
  scheduled_at: string;
  /** 취소되지 않은 체크가 있는지(판정 시각 기준). */
  has_active_log: boolean;
  kind: NotificationKind;
  recipient_user_id: string;
  quiet_start: string;
  quiet_end: string;
};

/** 이 후보를 보낼 시각(scheduled_for). 조용한 시간은 미복용 알림에만 적용한다. */
export function sendAt(c: Pick<NotifyCandidate, "kind" | "scheduled_at" | "quiet_start" | "quiet_end">): Date {
  const scheduled = new Date(c.scheduled_at);
  if (c.kind === "dose") return scheduled;
  return deferPastQuiet(new Date(scheduled.getTime() + MISSED_AFTER_MS), c.quiet_start, c.quiet_end);
}

/** now에 보내야 하면 보낼 시각, 아니면 null(아직 이르거나, 창이 지났거나, 이미 체크됨). */
export function dueAt(c: NotifyCandidate, now: Date): Date | null {
  if (c.has_active_log) return null;
  const at = sendAt(c);
  const t = now.getTime();
  if (t < at.getTime() || t >= at.getTime() + SEND_WINDOW_MS[c.kind]) return null;
  return at;
}

export type SlotKey = keyof typeof ko.notify.slots;

/** 예정 시각(KST)의 때. F-05-R1a 기본 시각(08:00·12:30·18:30·22:00)이 각각 아침·점심·저녁·취침이 되게 나눈다. */
export function slotOf(scheduledAt: string): SlotKey {
  const time = kstTime(scheduledAt);
  if (time >= "05:00" && time < "11:00") return "morning";
  if (time >= "11:00" && time < "16:00") return "lunch";
  if (time >= "16:00" && time < "21:00") return "evening";
  return "bedtime";
}

export type TemplateId = keyof typeof ko.notify.templates;
export const TEMPLATE_FOR: Record<NotificationKind, TemplateId> = { dose: "dose_v1", missed_dose: "missed_dose_v1" };

/** 템플릿 자리표시자에 넣을 수 있는 값. 약 이름 자리는 없다(EXP-4). */
export type TemplateValues = { name: string; time: string; slot: string };

export function renderTemplate(id: TemplateId, values: TemplateValues): { title: string; body: string } {
  const t = ko.notify.templates[id];
  const fill = (s: string) => s.replace(/\{(name|time|slot)\}/g, (_, key: keyof TemplateValues) => values[key]);
  return { title: fill(t.title), body: fill(t.body) };
}

/** 서비스 워커(public/sw.js)가 받는 내용. 건강정보 값·약 이름은 담지 않는다. */
export type PushPayload = { title: string; body: string; url: string; tag: string };

export function buildPayload(c: NotifyCandidate): PushPayload {
  const { title, body } = renderTemplate(TEMPLATE_FOR[c.kind], {
    name: c.profile_name,
    time: kstTime(c.scheduled_at),
    slot: ko.notify.slots[slotOf(c.scheduled_at)],
  });
  return { title, body, url: "/meds", tag: `${c.kind}-${c.dose_id}` };
}
