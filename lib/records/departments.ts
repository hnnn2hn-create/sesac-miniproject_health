// 진료과 기준표(D-09, PRD 5.3.3 DEP-1·DEP-2·DEP-6)와 진료과 결정 규칙(M-07, DEP-3·DEP-4).
// 결정적 순수 함수만 둔다. 약 이름·진단명·증상으로 진료과를 추정하지 않는다(DEP-4): 이 파일의 함수는
// 서류에 인쇄된 진료과 문자열, 같은 날 visit 기록, 기관명만 입력으로 받는다.
//
// ⚠ 검토 전 초안(Q-26): 코드·별칭은 간호사·약사 검토 뒤 확정한다(DEP-2). 심평원 진료과목 코드(hira)는
// HL7 Korea KR Core CodeSystem hira-medical-department v1.0.2(KR Core IG 2.0.0, 2025-08-29 생성,
// https://hl7korea.or.kr/fhir/krcore/CodeSystem-hira-medical-department.html, 2026-12-15 대조)와 맞췄고,
// 공공데이터포털 "건강보험심사평가원_코드테이블"(2024-05-24, 공공누리 제1유형, eval/SOURCES.md)의 진료과목코드와도
// 2026-12-15에 다시 대조했다(진료과 이름 전부 일치).
// 치과 세부 과(50~61)는 DEN, 한방 세부 과(80~88)는 KM의 별칭으로 둔다(DEP-1의 2단계는 내과만).
// 한방응급(88·89)은 KM 별칭으로 둔다. 표의 집계·기타 코드(27·28·31·40~44·60·90)는 진료과가 아니라서 대응하지 않는다.
// 기준표를 바꾸면 DEPARTMENT_TABLE_VERSION을 올리고,
// 코드는 지우지 않고 active = false로 사용 중지만 한다(DEP-6, 기존 기록 보존).

export const DEPARTMENT_TABLE_VERSION = "d09-draft-2026-12-15.3";
export const DEPARTMENT_TABLE_STATUS = "검토 전 초안(Q-26)";

export type DepartmentCode = string;

export type Department = {
  code: DepartmentCode;
  name: string;
  /** 2단계(내과 세부 분과)면 상위 코드. */
  parent: DepartmentCode | null;
  /** 심평원 진료과목 코드(대응표). 한방은 세부 과마다 코드가 달라(80~88) 대표 코드를 두지 않는다. */
  hira: string | null;
  /** 서류에 인쇄될 수 있는 다른 이름(공식 이름 포함하지 않음). */
  aliases: string[];
  active: boolean;
};

const d = (code: string, name: string, hira: string | null, aliases: string[] = [], parent: string | null = null): Department => ({
  code,
  name,
  parent,
  hira,
  aliases,
  active: true,
});

export const DEPARTMENTS: readonly Department[] = [
  d("GP", "일반의", "00"),
  d("IM", "내과", "01", ["일반내과"]),
  d("IM-CARD", "순환기내과", null, ["심장내과", "심혈관내과", "심장혈관내과", "순환기"], "IM"),
  d("IM-GI", "소화기내과", null, ["위장내과", "소화기"], "IM"),
  d("IM-PUL", "호흡기내과", null, ["폐내과", "호흡기"], "IM"),
  d("IM-ENDO", "내분비대사내과", null, ["내분비내과", "내분비대사", "내분비"], "IM"),
  d("IM-NEPH", "신장내과", null, ["콩팥내과", "신장"], "IM"),
  d("IM-HO", "혈액종양내과", null, ["종양내과", "혈액내과", "혈액종양"], "IM"),
  d("IM-ID", "감염내과", null, ["감염"], "IM"),
  d("IM-RHEU", "류마티스내과", null, ["류마티스"], "IM"),
  d("IM-ALLE", "알레르기내과", null, ["알레르기"], "IM"),
  d("NR", "신경과", "02"),
  d("NP", "정신건강의학과", "03", ["정신과", "신경정신과"]),
  d("GS", "외과", "04", ["일반외과"]),
  d("OS", "정형외과", "05"),
  d("NS", "신경외과", "06"),
  d("CS", "심장혈관흉부외과", "07", ["흉부외과", "흉부심장혈관외과"]),
  d("PS", "성형외과", "08"),
  d("AN", "마취통증의학과", "09", ["마취과", "통증의학과", "마취통증과"]),
  d("OG", "산부인과", "10", ["산과", "부인과"]),
  d("PD", "소아청소년과", "11", ["소아과"]),
  d("OPH", "안과", "12"),
  d("ENT", "이비인후과", "13"),
  d("DER", "피부과", "14"),
  d("URO", "비뇨의학과", "15", ["비뇨기과"]),
  d("RAD", "영상의학과", "16", ["방사선과", "진단방사선과"]),
  d("RO", "방사선종양학과", "17", ["치료방사선과"]),
  d("PATH", "병리과", "18"),
  d("LM", "진단검사의학과", "19", ["임상병리과"]),
  d("TB", "결핵과", "20"),
  d("RM", "재활의학과", "21"),
  d("NM", "핵의학과", "22"),
  d("FM", "가정의학과", "23"),
  d("EM", "응급의학과", "24", ["응급실"]),
  d("OEM", "직업환경의학과", "25", ["산업의학과"]),
  d("PM", "예방의학과", "26"),
  d("DEN", "치과", "49", [
    "치과의원",
    "구강악안면외과",
    "치과보철과",
    "치과교정과",
    "교정과",
    "소아치과",
    "치주과",
    "치과보존과",
    "보존과",
    "구강내과",
    "영상치의학과",
    "구강병리과",
    "예방치과",
    "통합치의학과",
  ]),
  d("KM", "한방", null, [
    "한의과",
    "한의원",
    "한방내과",
    "한방부인과",
    "한방소아과",
    "한방안·이비인후·피부과",
    "한방안이비인후피부과",
    "한방신경정신과",
    "침구과",
    "한방재활의학과",
    "사상체질과",
    "한방응급",
  ]),
  d("ETC", "기타", null),
];

const BY_CODE = new Map(DEPARTMENTS.map((x) => [x.code, x]));

export function departmentByCode(code: string | null | undefined): Department | null {
  return code ? (BY_CODE.get(code) ?? null) : null;
}

/** DEP-2 정규화: 전각 → 반각, 공백·괄호 제거. */
export function normalizeDepartmentName(raw: string): string {
  return raw.normalize("NFKC").replace(/[\s()[\]{}<>（）［］【】]/g, "");
}

const ALIAS_INDEX: Map<string, DepartmentCode> = (() => {
  const m = new Map<string, DepartmentCode>();
  for (const x of DEPARTMENTS) {
    if (!x.active) continue;
    for (const name of [x.name, ...x.aliases]) m.set(normalizeDepartmentName(name), x.code);
  }
  return m;
})();

/** DEP-2: 인쇄된 진료과 문자열 → 코드. 정규화 뒤 완전 일치만(부분 일치·유사도 없음). */
export function matchDepartment(raw: string | null | undefined): DepartmentCode | null {
  if (!raw) return null;
  const key = normalizeDepartmentName(raw);
  return key ? (ALIAS_INDEX.get(key) ?? null) : null;
}

/**
 * DEP-3 ③에 쓰는 이름: "…과"로 끝나는 진료과 이름·별칭과 한의원. "감염"·"신장"처럼 일반 낱말인 별칭과
 * 일반의·기타는 기관명 판정에 쓰지 않는다(오탐 방지).
 */
const INSTITUTION_SUFFIXES = ["의원", "병원", "클리닉", "센터", "의료원", "전문"];

const INSTITUTION_TERMS: { term: string; code: DepartmentCode }[] = (() => {
  const out: { term: string; code: DepartmentCode }[] = [{ term: "한의원", code: "KM" }];
  for (const x of DEPARTMENTS) {
    if (!x.active || x.code === "GP" || x.code === "ETC") continue;
    for (const name of [x.name, ...x.aliases]) {
      const term = normalizeDepartmentName(name);
      if (term.endsWith("과") && term.length >= 2) out.push({ term, code: x.code });
    }
  }
  return out;
})();

/**
 * DEP-3 ③: 기관명에 진료과 이름이 들어 있으면 그 진료과. 더 긴 이름 안에 든 짧은 이름(정형외과 안의 외과)은 버리고,
 * 서로 다른 진료과가 2개 이상 남으면(예: "가상내과정형외과의원") 정하지 않는다(null).
 */
export function departmentFromInstitution(institution: string | null | undefined): DepartmentCode | null {
  if (!institution) return null;
  const name = normalizeDepartmentName(institution);
  const hits: { start: number; end: number; code: DepartmentCode }[] = [];
  for (const { term, code } of INSTITUTION_TERMS) {
    let from = 0;
    for (;;) {
      const at = name.indexOf(term, from);
      if (at < 0) break;
      hits.push({ start: at, end: at + term.length, code });
      from = at + 1;
    }
  }
  // 진료과 이름 바로 뒤가 의원·병원 같은 기관 꼬리, 문자열 끝, 또는 다른 진료과 이름이어야 한다.
  // ("부산과학의원"의 "산과"처럼 낱말 중간에 우연히 든 이름은 버린다.)
  const bounded = hits.filter(
    (h) => h.end === name.length || INSTITUTION_SUFFIXES.some((s) => name.startsWith(s, h.end)) || hits.some((o) => o.start === h.end),
  );
  const outer = bounded.filter(
    (h) => !bounded.some((o) => o !== h && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start),
  );
  const codes = new Set(outer.map((h) => h.code));
  return codes.size === 1 ? [...codes][0] : null;
}

export type DepartmentSource = "document" | "same_day_visit" | "institution_name" | "user";

export type DepartmentDecision = {
  code: DepartmentCode | null;
  /** 서류에 인쇄된 문자열 원문(null 허용). */
  raw: string | null;
  source: DepartmentSource | null;
  /** ②③이면 true: 확인 화면에서 "추정" 표시와 함께 기본값으로만 보여 준다. */
  estimated: boolean;
};

export type SameDayVisit = {
  record_type: string;
  user_confirmed: boolean;
  occurred_on: string;
  institution_name: string | null;
  department_code?: string | null;
};

/**
 * M-07(DEP-3): ① 인쇄된 진료과 → ② 같은 프로필·기관·날짜의 확정 visit 기록 → ③ 기관명 → ④ 미분류. 정해지면 멈춘다.
 * visits는 같은 프로필의 기록만 넘긴다. 날짜가 없으면 ②를 건너뛴다.
 */
export function resolveDepartment(input: {
  printed: string | null | undefined;
  institution: string | null | undefined;
  date: string | null | undefined;
  visits: readonly SameDayVisit[];
}): DepartmentDecision {
  const raw = input.printed?.trim() ? input.printed.trim() : null;
  const fromDoc = matchDepartment(raw);
  if (fromDoc) return { code: fromDoc, raw, source: "document", estimated: false };

  if (input.date && input.institution) {
    const inst = normalizeDepartmentName(input.institution);
    const visit = input.visits.find(
      (v) =>
        v.record_type === "visit" &&
        v.user_confirmed &&
        v.occurred_on === input.date &&
        v.institution_name !== null &&
        normalizeDepartmentName(v.institution_name) === inst &&
        departmentByCode(v.department_code ?? null) !== null,
    );
    if (visit) return { code: visit.department_code ?? null, raw, source: "same_day_visit", estimated: true };
  }

  const fromInst = departmentFromInstitution(input.institution);
  if (fromInst) return { code: fromInst, raw, source: "institution_name", estimated: true };

  return { code: null, raw, source: null, estimated: false };
}

/** 사용자가 확인 화면에서 진료과를 고르면(기본값과 다를 때) source = user. 같은 값을 고르면 원래 판정을 유지한다. */
export function applyUserDepartment(decision: DepartmentDecision, chosen: DepartmentCode | null): DepartmentDecision {
  if (chosen === decision.code) return decision;
  if (chosen !== null && !departmentByCode(chosen)) throw new Error("기준표에 없는 진료과 코드입니다.");
  return { code: chosen, raw: decision.raw, source: chosen === null ? null : "user", estimated: false };
}

/** DEP-5 필터용: 내과를 고르면 IM과 세부 분과 전부. */
export function departmentAndChildren(code: DepartmentCode): DepartmentCode[] {
  return [code, ...DEPARTMENTS.filter((x) => x.parent === code).map((x) => x.code)];
}
