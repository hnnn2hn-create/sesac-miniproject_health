// 진료과별 타임라인(PRD F-03, 5.3.3 DEP-5)의 결정적 순수 함수: 필터 해석·적용, 날짜 묶음, 필터 선택지.
// 기록을 해석하거나 요약 문장을 만들지 않는다(F-03 금지 사항). 화면은 이 결과를 그대로 보여 준다.
import { isValidDate } from "@/lib/date/kst";
import type { HealthDocument, HealthRecord } from "@/lib/data/types";
import { DEPARTMENTS, departmentAndChildren, departmentByCode, type DepartmentCode } from "./departments";

/** "미분류" 필터 값(department_code가 null인 기록). */
export const UNCLASSIFIED = "none";

export type TimelineFilter = {
  /** 기준표 코드, UNCLASSIFIED, 또는 null(전체). */
  dept: DepartmentCode | typeof UNCLASSIFIED | null;
  institution: string | null;
  from: string | null;
  to: string | null;
};

export const EMPTY_FILTER: TimelineFilter = { dept: null, institution: null, from: null, to: null };

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined): string | null => {
  const s = Array.isArray(v) ? v[0] : v;
  const t = s?.trim();
  return t ? t : null;
};

/** URL 검색 매개변수 → 필터. 모르는 진료과 코드·날짜 형식이 아니면 그 조건은 버린다(전체로 본다). */
export function parseTimelineFilter(params: Params): TimelineFilter {
  const dept = one(params.dept);
  const from = one(params.from);
  const to = one(params.to);
  return {
    dept: dept === UNCLASSIFIED ? UNCLASSIFIED : dept && departmentByCode(dept) ? dept : null,
    institution: one(params.inst),
    from: from && isValidDate(from) ? from : null,
    to: to && isValidDate(to) ? to : null,
  };
}

/** 필터 → URL 검색 문자열(빈 조건은 뺀다). */
export function timelineQuery(filter: TimelineFilter): string {
  const q = new URLSearchParams();
  if (filter.dept) q.set("dept", filter.dept);
  if (filter.institution) q.set("inst", filter.institution);
  if (filter.from) q.set("from", filter.from);
  if (filter.to) q.set("to", filter.to);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** 날짜·기관·진료과로 걸러지는지(기록과 확인 대기 서류 공통). */
function inPeriod(date: string | null, filter: TimelineFilter): boolean {
  if (!filter.from && !filter.to) return true;
  if (!date) return false;
  return (!filter.from || date >= filter.from) && (!filter.to || date <= filter.to);
}

/**
 * DEP-5: "내과"(IM)는 IM과 세부 분과 전부, "순환기내과"(IM-CARD)는 IM-CARD만, "미분류"는 진료과 없는 기록만.
 * 기관은 완전 일치, 기간은 시작일·종료일 포함.
 */
export function filterRecords(records: readonly HealthRecord[], filter: TimelineFilter): HealthRecord[] {
  const codes = filter.dept && filter.dept !== UNCLASSIFIED ? new Set(departmentAndChildren(filter.dept)) : null;
  return records.filter((r) => {
    const code = r.department_code ?? null;
    if (filter.dept === UNCLASSIFIED && code !== null) return false;
    if (codes && (code === null || !codes.has(code))) return false;
    if (filter.institution && r.institution_name !== filter.institution) return false;
    return inPeriod(r.occurred_on, filter);
  });
}

/**
 * 확인 대기 서류(F-03 "확정 전 서류는 미확인 배지로 구분"). 진료과는 확인 전이라 정해지지 않았으므로
 * 진료과 필터를 고르면 보이지 않는다(미분류 필터 포함: 미분류는 확정 기록의 상태다).
 */
export function filterPendingDocuments(docs: readonly HealthDocument[], filter: TimelineFilter): HealthDocument[] {
  if (filter.dept) return [];
  return docs.filter(
    (d) => (!filter.institution || d.institution_name === filter.institution) && inPeriod(d.issued_at ?? null, filter),
  );
}

export type TimelineEntry =
  | { kind: "record"; date: string; record: HealthRecord }
  | { kind: "pending"; date: string | null; document: HealthDocument };

export type TimelineGroup = { date: string | null; entries: TimelineEntry[] };

/** 최근 날짜 먼저, 같은 날짜끼리 묶는다. 날짜를 모르는 확인 대기 서류는 맨 위 묶음(date = null). */
export function groupTimeline(records: readonly HealthRecord[], pending: readonly HealthDocument[]): TimelineGroup[] {
  const entries: TimelineEntry[] = [
    ...pending.map((document): TimelineEntry => ({ kind: "pending", date: document.issued_at ?? null, document })),
    ...records.map((record): TimelineEntry => ({ kind: "record", date: record.occurred_on, record })),
  ];
  entries.sort((a, b) => {
    if (a.date === b.date) return a.kind === b.kind ? 0 : a.kind === "pending" ? -1 : 1;
    if (a.date === null) return -1;
    if (b.date === null) return 1;
    return b.date.localeCompare(a.date);
  });
  const groups: TimelineGroup[] = [];
  for (const e of entries) {
    const last = groups.at(-1);
    if (last && last.date === e.date) last.entries.push(e);
    else groups.push({ date: e.date, entries: [e] });
  }
  return groups;
}

export type DepartmentOption = { code: DepartmentCode; name: string; level: 1 | 2 };

/**
 * 진료과 필터 선택지(F-03-R1 2단계): 기준표 순서대로 1단계 진료과, 내과 밑에 세부 분과(2단계).
 * 사용 중지 코드는 그 코드의 기록이 있을 때만 남긴다(DEP-6 기존 기록 보존).
 */
export function departmentOptions(records: readonly HealthRecord[] = []): DepartmentOption[] {
  const used = new Set(records.map((r) => r.department_code).filter(Boolean));
  const shown = DEPARTMENTS.filter((d) => d.active || used.has(d.code));
  const out: DepartmentOption[] = [];
  for (const d of shown.filter((x) => x.parent === null)) {
    out.push({ code: d.code, name: d.name, level: 1 });
    for (const c of shown.filter((x) => x.parent === d.code)) out.push({ code: c.code, name: c.name, level: 2 });
  }
  return out;
}

/** 기관 필터 선택지: 기록과 확인 대기 서류에 나온 기관, 가나다순. */
export function institutionOptions(records: readonly HealthRecord[], pending: readonly HealthDocument[] = []): string[] {
  const names = new Set<string>();
  for (const r of records) if (r.institution_name) names.add(r.institution_name);
  for (const d of pending) if (d.institution_name) names.add(d.institution_name);
  return [...names].sort((a, b) => a.localeCompare(b, "ko"));
}

/** 진료과 표시 이름(기준표). 코드가 없으면 null(화면이 "미분류"로 보인다). */
export function departmentLabel(code: string | null | undefined): string | null {
  return departmentByCode(code ?? null)?.name ?? null;
}

/** 진료과 지정 입력 검사: 기준표에 있는 사용 중 코드만. */
export function isAssignableDepartment(code: unknown): code is DepartmentCode {
  if (typeof code !== "string") return false;
  const d = departmentByCode(code);
  return d !== null && d.active;
}

export type TimelineView = {
  groups: TimelineGroup[];
  departments: DepartmentOption[];
  institutions: string[];
  /** 필터 전 항목 수(기록 + 확인 대기 서류). */
  total: number;
};

/** 타임라인 첫 화면 재료를 한 번에 만든다(조회 결과 → 필터 → 날짜 묶음, 선택지). AC-F03-4 측정 대상. */
export function buildTimeline(data: { records: readonly HealthRecord[]; pending: readonly HealthDocument[] }, filter: TimelineFilter): TimelineView {
  return {
    groups: groupTimeline(filterRecords(data.records, filter), filterPendingDocuments(data.pending, filter)),
    departments: departmentOptions(data.records),
    institutions: institutionOptions(data.records, data.pending),
    total: data.records.length + data.pending.length,
  };
}
