// M-06 용법 파서(PRD F-05-R1·R1a·R2, 5.3 M-06): 확정 처방의 1일 횟수·총 일수·용법 문구 → 일정 미리보기 재료.
// 결정적 규칙만 쓴다(모델 없음). 해석할 수 없으면 일정을 만들지 않고 사용자가 직접 시각을 정하게 한다(F-05-R1).
// 앱의 시각은 모두 KST(Asia/Seoul) 벽시계 시각 "HH:MM"이다.

/** F-05-R1a 고정 기본 시각(KST). 5~6회는 기본값이 없어 직접 설정한다. */
export const DEFAULT_TIMES: Readonly<Record<1 | 2 | 3 | 4, readonly string[]>> = {
  1: ["08:00"],
  2: ["08:00", "18:30"],
  3: ["08:00", "12:30", "18:30"],
  4: ["08:00", "12:30", "18:30", "22:00"],
};

/** 용법 문구의 때(아침·점심·저녁·취침) → F-05-R1a 기본 시각. */
const SLOT_TIMES = { morning: "08:00", noon: "12:30", evening: "18:30", bedtime: "22:00" } as const;
type Slot = keyof typeof SLOT_TIMES;

/** 1일 최대 횟수(직접 설정 포함). seed·DB 함수와 같다. */
export const MAX_TIMES_PER_DAY = 6;

export type RegimenInput = {
  times_per_day: number | null;
  total_days: number | null;
  instructions_raw: string | null;
};

export type ManualReason =
  /** 1일 횟수를 알 수 없음 */
  | "unknown_frequency"
  /** 5회 이상: 기본 시각 없음(F-05-R1a) */
  | "many_times"
  /** 격일·주 N회 같은 매일이 아닌 용법 */
  | "non_daily"
  /** 처방 칸의 1일 횟수와 용법 문구의 횟수가 다름 */
  | "conflict";

export type ParsedRegimen =
  | {
      kind: "scheduled";
      times_per_day: number;
      /** 미리보기 기본 시각(오름차순). 사용자는 바꿀 수 있다. */
      times: string[];
      total_days: number | null;
      /** 시각 근거: F-05-R1a 기본값 또는 용법 문구의 때(아침·저녁 등). */
      times_from: "default" | "instructions";
    }
  /** F-05-R2: 필요할 때 먹는 약. 정시 일정 없이 수동 기록만. */
  | { kind: "prn"; total_days: number | null }
  /** 해석 불가: 일정을 만들지 않고 직접 설정(F-05-R1). */
  | { kind: "manual"; reason: ManualReason; times_per_day: number | null; total_days: number | null };

const KOREAN_COUNT: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };

/** 비교용 정규화: 전각→반각(NFKC), 소문자, 가운뎃점·쉼표·슬래시는 공백. */
export function normalizeInstructions(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[·ㆍ・,，/、]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SYMPTOMS =
  "통증|발열|열|고열|두통|치통|생리통|복통|흉통|기침|가래|콧물|가려움|불면|잠\\s*안\\s*올|구토|메스꺼움|구역|어지러움|변비|설사|발작|호흡곤란|숨\\s*찰|불안|경련|알레르기";
const PRN_PATTERNS: RegExp[] = [
  /필요\s*(?:시|할\s*때|한\s*경우|하면|에\s*따라)/,
  /(?:^|[^a-z])p\.?\s?r\.?\s?n(?:[^a-z]|$)/,
  /아플\s*때/,
  /증상\s*(?:이\s*)?(?:시(?![가-힣])|있을\s*때|나타날\s*때|심할\s*때)/,
  new RegExp(`(?:${SYMPTOMS})\\s*(?:이|가)?\\s*(?:(?:있을|심할|날|생길|나타날|있으면|나면|심하면)\\s*(?:때|경우)?|(?:발생\\s*)?시(?![가-힣]))`),
];

const NON_DAILY_PATTERNS: RegExp[] = [
  /격일/,
  /이틀\s*(?:에|마다)/,
  /\d+\s*일\s*(?:마다|간격|에\s*한\s*번|에\s*1\s*(?:회|번))/,
  /주\s*\d+\s*(?:회|번)/,
  /주\s*(?:한|두|세|네)\s*번/,
  /(?:일주일|1\s*주일?|한\s*주|한\s*달)\s*(?:에|마다)/,
  /매주|매월/,
  /월\s*\d+\s*(?:회|번)/,
];

/** 용법 문구에 적힌 1일 횟수. 없으면 null. */
function countFromText(t: string): number | null {
  const digit = /(?:1\s*일|하루|일|1\s*日|日)\s*(\d{1,2})\s*(?:회|번|차례|回)/.exec(t);
  if (digit) return Number(digit[1]);
  const word = /(?:1\s*일|하루)\s*(한|두|세|네|다섯|여섯)\s*(?:번|차례)/.exec(t);
  if (word) return KOREAN_COUNT[word[1]];
  const latin = /(?:^|[^a-z])(qd|qam|qpm|qhs|hs|bid|tid|qid)(?:[^a-z]|$)/.exec(t);
  if (latin) return { qd: 1, qam: 1, qpm: 1, qhs: 1, hs: 1, bid: 2, tid: 3, qid: 4 }[latin[1]] ?? null;
  if (/매\s*(?:끼|식후|식전|식간)|삼시\s*세\s*끼|세\s*끼/.test(t)) return 3;
  return null;
}

/** 용법 문구의 때(아침·점심·저녁·취침). 순서는 하루 순서. */
function slotsFromText(t: string): Slot[] {
  const slots: Slot[] = [];
  if (/아침|조식|기상/.test(t)) slots.push("morning");
  if (/점심|중식|낮/.test(t)) slots.push("noon");
  if (/저녁|석식/.test(t)) slots.push("evening");
  if (/취침|자기\s*전|잠자기|잠\s*들기|(?:^|[^a-z])q?hs(?:[^a-z]|$)/.test(t)) slots.push("bedtime");
  return slots;
}

/** 처방 칸에 총 일수가 없을 때 문구의 "N일분"·"N일간". */
function daysFromText(t: string): number | null {
  const m = /(\d{1,3})\s*일\s*(?:분|간|치)/.exec(t);
  const n = m ? Number(m[1]) : null;
  return n !== null && n >= 1 ? n : null;
}

const positiveInt = (n: number | null): number | null => (n !== null && Number.isInteger(n) && n >= 1 ? n : null);

/**
 * M-06: 확정 처방 → 일정 미리보기 재료.
 * 순서: ① PRN 문구면 prn ② 매일이 아닌 용법이면 manual ③ 1일 횟수 = 처방 칸 → 문구의 횟수 → 문구의 때 개수
 * ④ 처방 칸과 문구의 횟수가 다르면 manual(conflict) ⑤ 1~4회면 scheduled(문구의 때가 횟수와 맞으면 그 때의 시각, 아니면 기본 시각),
 * 5회 이상은 manual(many_times).
 */
export function parseRegimen(input: RegimenInput): ParsedRegimen {
  const text = normalizeInstructions(input.instructions_raw ?? "");
  const total_days = positiveInt(input.total_days) ?? daysFromText(text);

  if (PRN_PATTERNS.some((re) => re.test(text))) return { kind: "prn", total_days };

  const fieldCount = positiveInt(input.times_per_day);
  if (NON_DAILY_PATTERNS.some((re) => re.test(text))) {
    return { kind: "manual", reason: "non_daily", times_per_day: fieldCount, total_days };
  }

  const textCount = countFromText(text);
  const slots = slotsFromText(text);
  if (fieldCount !== null && textCount !== null && fieldCount !== textCount) {
    return { kind: "manual", reason: "conflict", times_per_day: fieldCount, total_days };
  }
  const count = fieldCount ?? textCount ?? (slots.length > 0 ? slots.length : null);
  if (count === null) return { kind: "manual", reason: "unknown_frequency", times_per_day: null, total_days };
  if (count > 4) return { kind: "manual", reason: "many_times", times_per_day: count, total_days };

  if (slots.length === count) {
    return { kind: "scheduled", times_per_day: count, times: slots.map((s) => SLOT_TIMES[s]), total_days, times_from: "instructions" };
  }
  return { kind: "scheduled", times_per_day: count, times: [...DEFAULT_TIMES[count as 1 | 2 | 3 | 4]], total_days, times_from: "default" };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * 사용자가 미리보기에서 고친 시각(입력값 그대로) → 저장할 시각. 빈 칸은 버리고 정렬한다.
 * 형식이 틀리거나, 같은 시각이 겹치거나, 0개 또는 6개를 넘으면 null(저장하지 않음).
 */
export function normalizeScheduleTimes(raw: readonly unknown[]): string[] | null {
  const times = raw.map((v) => (typeof v === "string" ? v.trim().slice(0, 5) : "")).filter((v) => v !== "");
  if (times.length === 0 || times.length > MAX_TIMES_PER_DAY) return null;
  if (!times.every((t) => TIME_RE.test(t))) return null;
  if (new Set(times).size !== times.length) return null;
  return times.sort();
}
