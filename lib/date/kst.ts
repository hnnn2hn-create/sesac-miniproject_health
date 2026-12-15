// 앱의 날짜 판정은 Asia/Seoul 기준으로 한다(MVP-SPEC 2절, PRD 8.8).
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 주어진 시각의 KST 날짜(YYYY-MM-DD). */
export function kstDate(now: Date): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 실제 달력에 있는 YYYY-MM-DD인지. */
export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** YYYY-MM-DD에 days일을 더한다. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 두 날짜 사이 일수(b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** KST 날짜와 HH:MM을 timestamptz 문자열(+09:00)로. */
export function kstTimestamp(date: string, time: string): string {
  return `${date}T${time}:00+09:00`;
}

/** 만 나이(생일이 지나야 한 살 더). today는 KST 날짜(YYYY-MM-DD). */
export function ageOn(birth: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
  return today.slice(5) < birth.slice(5) ? years - 1 : years;
}

/** timestamptz 문자열의 KST 시각(HH:MM). */
export function kstTime(iso: string): string {
  return new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString().slice(11, 16);
}
