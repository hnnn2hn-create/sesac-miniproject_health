// 진료 전 요약 카드 결정적 집계(PRD F-04-R1·R1a·R2·R3·R15, M-11). LLM·해석 문장 없이 확정 데이터만 모은다.
// DB의 private.card_blocks(supabase/migrations/20261219120000_s3_1_card.sql)와 결과가 같아야 한다
// (tests/db/card-parity.test.ts가 같은 데이터로 두 결과를 비교한다). 규칙을 바꾸면 두 곳과 CARD_SCHEMA_VERSION을 함께 고친다.
import { createHash } from "node:crypto";
import { addDays, kstDate, kstTimestamp } from "@/lib/date/kst";
import type { HealthRecord, Medication, SelfReport, SelfReportCategory, Symptom } from "@/lib/data/types";
import { isTakingNow } from "@/lib/meds/doses";

/** 카드 템플릿 버전(D-27, SemVer). 블록·항목·상한이 바뀌면 올린다(SV-4). */
export const CARD_SCHEMA_VERSION = "1.0.0";
/** 블록별 표시 상한(F-04-R15). A블록(복용약)은 생략하지 않는다. */
export const CARD_LIMITS = { b: 10, c: 10, d: 10, e: 5 } as const;
/** "최근 종료" 범위(F-04-R1: 최근 30일 안에 끝난 약). */
const RECENT_END_DAYS = 30;

export type CardMedication = {
  medication_id: string;
  drug_name: string;
  dose_per_time: number | null;
  dose_unit: string | null;
  times_per_day: number | null;
  is_prn: boolean;
  instructions: string | null;
  /** document = 서류 근거(발행일·기관), self_report = 환자 자가 보고(입력일). F-04-R3·R13. */
  source_kind: "document" | "self_report";
  source_date: string | null;
  source_institution: string | null;
  /** 출처 기록(앱 안 출처 링크). 공개 화면에서는 쓰지 않는다(F-04-R8). */
  source_record_id: string | null;
};

export type CardReviewReason = "unknown" | "reconfirm" | "ended";
export type CardReviewMedication = CardMedication & { reason: CardReviewReason; ended_on: string | null };

export type CardRecord = {
  record_id: string;
  record_type: HealthRecord["record_type"];
  occurred_on: string;
  institution: string | null;
  title: string;
  department_code: string | null;
};

export type CardSelfReport = { self_report_id: string; category: SelfReportCategory; content: string; reported_on: string };
export type CardSymptom = { symptom_id: string; body_part: string; severity: number; started_on: string; note: string };

type Limited<T> = { items: T[]; more: number };

export type CardBlocks = {
  a: { items: CardMedication[] };
  a_review: { items: CardReviewMedication[] };
  b: Limited<CardRecord>;
  c: Limited<CardRecord>;
  d: Limited<CardSelfReport>;
  e: Limited<CardSymptom>;
};

export type PreVisitCard = {
  card_schema_version: string;
  /** 카드 기준 시각(KST, 초 단위). */
  as_of: string;
  /** 방문 진료과 초점은 Stage 1(F-04-R16). 0a는 항상 null. */
  focus_department: null;
  blocks: CardBlocks;
  /** 만든 시각(결정성 해시에서 뺀다, AC-F04-2). */
  generated_at?: string;
};

/** 한 프로필의 데이터(미확인 기록 포함). 거르기는 buildCard가 한다. */
export type CardInput = {
  records: HealthRecord[];
  medications: Medication[];
  selfReports: SelfReport[];
  symptoms: Symptom[];
};

/** 시각의 KST 표기(YYYY-MM-DDTHH:MM:SS+09:00, 초 미만 버림). DB의 to_char 형식과 같다. */
export function kstIso(at: Date): string {
  return `${new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 19)}+09:00`;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** 날짜·시각 문자열 내림차순(같은 형식끼리만 비교한다). */
const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

function limited<T>(items: T[], limit: number): Limited<T> {
  return { items: items.slice(0, limit), more: Math.max(items.length - limit, 0) };
}

function classify(m: Medication, day: string): { bucket: "a" | CardReviewReason | null; ended_on: string | null; confirmed_on: string } {
  const confirmedOn = m.status_confirmed_at ? kstDate(new Date(m.status_confirmed_at)) : m.course_start;
  const pastEnd = m.expected_end_date !== null && m.expected_end_date < day;
  // "복용 중"(A블록)은 복약 화면과 같은 판정(lib/meds/doses.ts isTakingNow)을 쓴다. 확인 시각이 없는 예전 상태는 처방일로 본다.
  const takingNow = isTakingNow({ ...m, status_confirmed_at: m.status_confirmed_at ?? kstTimestamp(m.course_start, "00:00") }, day);
  const endedOn =
    m.status === "stopped_by_user"
      ? confirmedOn
      : m.status === "ended" || (m.status === "active" && pastEnd)
        ? (m.expected_end_date ?? confirmedOn)
        : null;
  let bucket: "a" | CardReviewReason | null = null;
  if (takingNow) bucket = "a";
  else if (m.status === "unknown") bucket = "unknown";
  else if (m.status === "active" && !pastEnd) bucket = "reconfirm";
  else if ((m.status === "stopped_by_user" ? confirmedOn : (m.expected_end_date ?? confirmedOn)) >= addDays(day, -RECENT_END_DAYS)) bucket = "ended";
  return { bucket, ended_on: endedOn, confirmed_on: confirmedOn };
}

/**
 * 카드 블록을 만든다. 날짜 판정은 모두 asOf의 KST 날짜로 한다(F-04-R1a). 현재 시각을 읽지 않는다.
 * - 미확인 기록(user_confirmed = false)은 어느 블록에도 없다(AC-F04-1).
 * - 자가 보고·증상 메모는 카드 포함이 켜진 것만(F-02-R2, AC-F02-1).
 */
export function buildCardBlocks(input: CardInput, asOf: Date): CardBlocks {
  const day = kstDate(asOf);
  const confirmed = input.records.filter((r) => r.user_confirmed);
  const recordById = new Map(confirmed.map((r) => [r.id, r]));

  const a: CardMedication[] = [];
  const review: CardReviewMedication[] = [];
  const meds = input.medications
    .filter((m) => m.source_kind !== "self_report" || m.include_in_card === true)
    .sort((x, y) => desc(x.course_start, y.course_start) || byId(x, y));
  for (const m of meds) {
    const { bucket, ended_on, confirmed_on } = classify(m, day);
    if (!bucket) continue;
    const src =
      m.source_kind === "document"
        ? (m.source_record_ids
            .map((id) => recordById.get(id))
            .filter((r): r is HealthRecord => r !== undefined)
            .sort((x, y) => desc(x.occurred_on, y.occurred_on) || -byId(x, y))[0] ?? null)
        : null;
    const item: CardMedication = {
      medication_id: m.id,
      drug_name: m.drug_name_raw,
      dose_per_time: m.dose_per_time,
      dose_unit: m.dose_unit,
      times_per_day: m.times_per_day,
      is_prn: m.is_prn,
      instructions: m.instructions_raw,
      source_kind: m.source_kind,
      source_date: m.source_kind === "document" ? (src?.occurred_on ?? null) : confirmed_on,
      source_institution: src?.institution_name ?? null,
      source_record_id: src?.id ?? null,
    };
    if (bucket === "a") a.push(item);
    else review.push({ ...item, reason: bucket, ended_on });
  }

  const visible = confirmed.filter((r) => r.occurred_on <= day).sort((x, y) => desc(x.occurred_on, y.occurred_on) || byId(x, y));
  const toItem = (r: HealthRecord): CardRecord => ({
    record_id: r.id,
    record_type: r.record_type,
    occurred_on: r.occurred_on,
    institution: r.institution_name ?? null,
    title: r.title,
    department_code: r.department_code ?? null,
  });
  const isC = (r: HealthRecord) => r.record_type === "diagnosis" || r.record_type === "surgery";

  const asOfMs = asOf.getTime();
  const reports = input.selfReports
    .filter((r) => r.include_in_card && Date.parse(r.reported_at) <= asOfMs)
    .sort((x, y) => Date.parse(y.reported_at) - Date.parse(x.reported_at) || byId(x, y))
    .map((r) => ({ self_report_id: r.id, category: r.category, content: r.content, reported_on: kstDate(new Date(r.reported_at)) }));
  const notes = input.symptoms
    .filter((s) => s.include_in_card && s.started_on <= day)
    .sort((x, y) => desc(x.started_on, y.started_on) || byId(x, y))
    .map((s) => ({ symptom_id: s.id, body_part: s.body_part, severity: s.severity, started_on: s.started_on, note: s.note }));

  return {
    a: { items: a },
    a_review: { items: review },
    b: limited(visible.filter((r) => !isC(r)).map(toItem), CARD_LIMITS.b),
    c: limited(visible.filter(isC).map(toItem), CARD_LIMITS.c),
    d: limited(reports, CARD_LIMITS.d),
    e: limited(notes, CARD_LIMITS.e),
  };
}

export function buildCard(input: CardInput, asOf: Date): PreVisitCard {
  return { card_schema_version: CARD_SCHEMA_VERSION, as_of: kstIso(asOf), focus_department: null, blocks: buildCardBlocks(input, asOf) };
}

/** 키를 정렬한 JSON(정규화). 배열 순서는 집계가 정한 순서를 그대로 쓴다. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

/** 결정성 해시(AC-F04-2): generated_at을 뺀 카드의 정규화 JSON SHA-256. */
export function cardHash(card: PreVisitCard): string {
  const rest: Omit<PreVisitCard, "generated_at"> & { generated_at?: string } = { ...card };
  delete rest.generated_at;
  return createHash("sha256").update(canonicalJson(rest)).digest("hex");
}
