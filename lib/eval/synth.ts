// 합성 처방전 평가셋(PRD D-11, AC-F01-5 ①). 가상값만 쓴다: 가상 이름·가상 주민등록번호·가상 기관.
// 약 이름은 식약처 허가정보 파일에서 시드로 무작위 추출한다. 정답은 부록 A 1.3.0 형식(extractionSchema 통과).
// 분할: 전체 60장, test 40장·train 20장(2026-12-11 최소 MVP 조정). 시드가 같으면 생성·분할이 항상 같다.
import type { Extraction } from "@/lib/extraction/schema";
import type { DrugRow } from "./drugs";
import { createRng, intBetween, pick, seedOf, shuffled, type Rng } from "./random";

export const EVAL_SEED = 20261215;
export const SYNTHETIC_TOTAL = 60;
export const SYNTHETIC_TEST = 40;

export type Split = "train" | "test";

/** 서식에 인쇄되는 값(정답과 같은 값 + 정답에 없는 식별자). */
export type PrintedForm = {
  patient: string;
  rrn: string;
  institution: string;
  issued: string;
  department: string | null;
  diagnosisCode: string | null;
  items: { name: string; dose: number; unit: string; times: number; days: number; instructions: string }[];
};

export type SyntheticSample = {
  id: string;
  split: Split;
  form: PrintedForm;
  truth: Extract<Extraction, { document_type: "prescription" }>;
};

const SURNAMES = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];
const GIVEN = ["상민", "시험", "예시", "표본", "가람", "누리", "다온", "라온", "보람", "새봄"];
const PLACES = ["가상", "시험", "예시", "표본", "모의"];
const CLINIC_KINDS = [
  { suffix: "내과의원", department: "내과" },
  { suffix: "정형외과의원", department: "정형외과" },
  { suffix: "이비인후과의원", department: "이비인후과" },
  { suffix: "가정의학과의원", department: "가정의학과" },
  { suffix: "피부과의원", department: "피부과" },
  { suffix: "의원", department: null },
];
const DIAGNOSIS_CODES = ["I10", "E11.9", "J06.9", "M54.5", "L30.9", "K21.0"];
const INSTRUCTIONS = ["식후 30분", "아침 식후 30분", "아침·저녁 식후 30분", "취침 전", "식전 30분", "필요할 때"];
const DAYS = [3, 5, 7, 14, 28, 30];
const DOSES = [0.5, 1, 1, 1, 2];

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** 형식이 맞는 가상 주민등록번호(실제 날짜·성별 자리 1~4). 평가에서 가림 누락을 재려고 일부러 형식을 맞춘다. */
function fakeRrn(rng: Rng): string {
  const year = intBetween(rng, 1940, 2005);
  const month = intBetween(rng, 1, 12);
  const day = intBetween(rng, 1, 28);
  const male = rng() < 0.5;
  const gender = year >= 2000 ? (male ? 3 : 4) : male ? 1 : 2;
  return `${pad(year % 100)}${pad(month)}${pad(day)}-${gender}${pad(intBetween(rng, 0, 999999), 6)}`;
}

function issuedDate(rng: Rng): string {
  return `2026-${pad(intBetween(rng, 1, 11))}-${pad(intBetween(rng, 1, 28))}`;
}

const unitOf = (name: string) => (name.includes("캡슐") ? "캡슐" : name.includes("시럽") ? "mL" : "정");

const present = <T>(value: T) => ({ value, confidence: 1, source: { page: 1, bbox: null } });
const absent = (absent_reason: "not_on_document" | "not_extracted") => ({
  value: null,
  confidence: 0,
  source: { page: 1, bbox: null },
  absent_reason,
});

export function truthOf(form: PrintedForm): SyntheticSample["truth"] {
  return {
    schema_version: "1.3.0",
    document_type: "prescription",
    document_type_confidence: 1,
    issued_at: present(form.issued),
    institution: present(form.institution),
    patient_name: absent("not_extracted"),
    user_confirmed: false,
    fields: {
      prescribed_on: present(form.issued),
      diagnosis_code: form.diagnosisCode ? present(form.diagnosisCode) : absent("not_on_document"),
      department: form.department ? present(form.department) : absent("not_on_document"),
      items: form.items.map((it) => ({
        drug_name: present(it.name),
        dose_per_time: present(it.dose),
        dose_unit: present(it.unit),
        times_per_day: present(it.times),
        total_days: present(it.days),
        instructions: present(it.instructions),
      })),
    },
  };
}

function makeForm(rng: Rng, drugs: readonly DrugRow[]): PrintedForm {
  const kind = pick(rng, CLINIC_KINDS);
  const count = intBetween(rng, 1, Math.min(4, drugs.length));
  const chosen = shuffled(rng, drugs).slice(0, count);
  return {
    patient: `${pick(rng, SURNAMES)}${pick(rng, GIVEN)}`,
    rrn: fakeRrn(rng),
    institution: `${pick(rng, PLACES)}${kind.suffix}`,
    issued: issuedDate(rng),
    // 진료과가 인쇄되지 않은 서식도 섞는다(DEP-3 ①이 없는 경우).
    department: kind.department && rng() < 0.6 ? kind.department : null,
    diagnosisCode: rng() < 0.5 ? pick(rng, DIAGNOSIS_CODES) : null,
    items: chosen.map((d) => ({
      name: d.name,
      dose: pick(rng, DOSES),
      unit: unitOf(d.name),
      times: intBetween(rng, 1, 3),
      days: pick(rng, DAYS),
      instructions: pick(rng, INSTRUCTIONS),
    })),
  };
}

/** 시드로 train/test 분할을 고정한다: id를 섞어 앞 testCount개가 test. */
export function assignSplits(ids: readonly string[], seed: number, testCount: number): Map<string, Split> {
  const order = shuffled(createRng(seed ^ 0x5eed), ids);
  return new Map(order.map((id, i) => [id, i < testCount ? "test" : "train"]));
}

/** 합성 평가셋 전체를 만든다(순수 함수). */
export function generateSynthetic(
  drugs: readonly DrugRow[],
  seed: number = EVAL_SEED,
  total: number = SYNTHETIC_TOTAL,
  testCount: number = SYNTHETIC_TEST,
): SyntheticSample[] {
  if (drugs.length === 0) throw new Error("약 목록이 비어 있습니다.");
  const ids = Array.from({ length: total }, (_, i) => `syn-${pad(i + 1, 3)}`);
  const splits = assignSplits(ids, seed, testCount);
  return ids.map((id) => {
    const form = makeForm(createRng(seed ^ seedOf(id)), drugs);
    return { id, split: splits.get(id)!, form, truth: truthOf(form) };
  });
}
