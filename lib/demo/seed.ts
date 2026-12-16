// [MVP 전용 — 0b B-0에서 삭제] 시연 데이터(seed/demo.json) 검증과 메모리 저장소 상태 만들기.
// PRD 6.5 ACC-7, 12장 "화면 먼저 개발과 시연 모드".
import { z } from "zod";
import { CONSENT_VERSIONS, MVP_CONSENT_TYPES } from "@/lib/consent";
import { addDays, daysBetween, isValidDate, kstTimestamp } from "@/lib/date/kst";
import type { DemoStore, MedicationDose, MedicationLog } from "@/lib/data/types";
import { parseRegimen } from "@/lib/meds/regimen";
import { matchDepartment } from "@/lib/records/departments";

const RELATIVE_DATE = /^today(?:([+-])(\d{1,4}))?$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** 시연 일정을 만들 때 오늘 뒤로 며칠까지 예정 시각을 만든다. */
const DOSE_HORIZON_DAYS = 7;

const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "키는 영문 소문자·숫자·-로 40자 이내");
const dateInput = z
  .string()
  .refine((v) => RELATIVE_DATE.test(v) || isValidDate(v), "날짜는 YYYY-MM-DD 또는 today, today-3, today+2 형식");
const name = z.string().trim().min(1, "비어 있으면 안 됨").max(40, "40자 이내");

export const seedSchema = z
  .object({
    $comment: z.string().optional(),
    current_user: key,
    people: z
      .array(z.object({ key, name, birth_date: z.string().refine(isValidDate, "생년월일은 YYYY-MM-DD") }))
      .min(1, "사람이 1명 이상 있어야 함"),
    family: z.array(
      z.object({
        profile: key,
        member: key,
        relation: name,
        preset: z.enum(["view", "view_edit"], { error: "preset은 view(보기) 또는 view_edit(보기+편집)" }),
      }),
    ),
    documents: z.array(
      z.object({
        key,
        profile: key,
        type: z.literal("prescription", { error: "시연 서류 유형은 현재 prescription만 지원" }),
        issued_on: dateInput,
        institution: name,
        department: name.nullable().optional(),
        /** false면 미확인 기록(타임라인 미확인 배지 시연, F-03-R4). */
        confirmed: z.boolean().default(true),
      }),
    ),
    medications: z.array(
      z.object({
        key,
        document: key,
        drug_name: z.string().trim().min(1, "약 이름이 비어 있음").max(80),
        dose_per_time: z.number().positive("1회량은 0보다 커야 함"),
        dose_unit: z.string().trim().min(1).max(10),
        times_per_day: z.number().int().min(1, "1일 횟수는 1~6").max(6, "1일 횟수는 1~6"),
        total_days: z.number().int().min(1, "총 투약일수는 1~180").max(180, "총 투약일수는 1~180"),
        instructions: z.string().max(80),
        times: z.array(z.string().regex(TIME, "시각은 HH:MM(24시간)")),
      }),
    ),
    dose_checks: z.array(
      z.object({
        medication: key,
        date: dateInput,
        time: z.string().regex(TIME, "시각은 HH:MM(24시간)"),
        checked_by: key,
      }),
    ),
    self_reports: z
      .array(
        z.object({
          profile: key,
          category: z.enum(["allergy", "past_history", "surgery_history", "other"], {
            error: "category는 allergy·past_history·surgery_history·other",
          }),
          content: z.string().trim().min(1, "내용이 비어 있음").max(200),
          reported_by: key,
          reported_on: dateInput,
          include_in_card: z.boolean(),
        }),
      )
      .default([]),
    symptoms: z.array(
      z.object({
        profile: key,
        body_part: name,
        severity: z.number().int().min(0, "강도는 0~10").max(10, "강도는 0~10"),
        started_on: dateInput,
        note: z.string().max(1000),
        include_in_card: z.boolean(),
      }),
    ),
  })
  .strict();

export type SeedInput = z.infer<typeof seedSchema>;

export type SeedResult = { ok: true; store: DemoStore } | { ok: false; errors: string[] };

export function resolveDate(value: string, today: string): string {
  const m = RELATIVE_DATE.exec(value);
  if (!m) return value;
  if (!m[1]) return today;
  return addDays(today, (m[1] === "-" ? -1 : 1) * Number(m[2]));
}

const userId = (k: string) => `u-${k}`;
const profileId = (k: string) => `p-${k}`;

function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((acc, p) => (typeof p === "number" ? `${acc}[${p}]` : acc ? `${acc}.${String(p)}` : String(p)), "");
}

/** 형식 검사(zod) → 참조·권한 검사 → 저장소 상태. 실패하면 경로가 붙은 한국어 오류 목록. */
export function buildStore(raw: unknown, today: string): SeedResult {
  const parsed = seedSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${formatPath(i.path) || "(최상위)"}: ${i.message}`) };
  }
  const seed = parsed.data;
  const errors: string[] = [];
  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);

  const dupes = (items: { key: string }[], label: string) => {
    const seen = new Set<string>();
    items.forEach((it, i) => {
      if (seen.has(it.key)) err(`${label}[${i}].key`, `키 "${it.key}"가 중복됨`);
      seen.add(it.key);
    });
  };
  dupes(seed.people, "people");
  dupes(seed.documents, "documents");
  dupes(seed.medications, "medications");

  const people = new Map(seed.people.map((p) => [p.key, p]));
  const documents = new Map(seed.documents.map((d) => [d.key, d]));
  const medications = new Map(seed.medications.map((m) => [m.key, m]));

  if (!people.has(seed.current_user)) err("current_user", `people에 없는 사람 "${seed.current_user}"`);
  seed.people.forEach((p, i) => {
    if (p.birth_date > today) err(`people[${i}].birth_date`, "미래 날짜");
  });

  const editors = new Map<string, Set<string>>(); // profile key → 편집 가능한 사람 key
  seed.people.forEach((p) => editors.set(p.key, new Set([p.key])));
  const pairs = new Set<string>();
  seed.family.forEach((f, i) => {
    if (!people.has(f.profile)) err(`family[${i}].profile`, `people에 없는 사람 "${f.profile}"`);
    if (!people.has(f.member)) err(`family[${i}].member`, `people에 없는 사람 "${f.member}"`);
    if (f.profile === f.member) err(`family[${i}]`, "자기 자신에게 권한을 줄 수 없음");
    const pair = `${f.profile}/${f.member}`;
    if (pairs.has(pair)) err(`family[${i}]`, `같은 프로필·구성원 조합이 중복됨(${pair})`);
    pairs.add(pair);
    if (f.preset === "view_edit") editors.get(f.profile)?.add(f.member);
  });

  seed.documents.forEach((d, i) => {
    if (!people.has(d.profile)) err(`documents[${i}].profile`, `people에 없는 사람 "${d.profile}"`);
    if (resolveDate(d.issued_on, today) > today) err(`documents[${i}].issued_on`, "미래 날짜");
  });

  seed.medications.forEach((m, i) => {
    if (!documents.has(m.document)) err(`medications[${i}].document`, `documents에 없는 서류 "${m.document}"`);
    // 빈 times = 일정 미리보기를 아직 확인하지 않은 약(S4-1 시연, AC-F05-2)
    if (m.times.length !== 0 && m.times.length !== m.times_per_day) {
      err(`medications[${i}].times`, `시각 ${m.times.length}개가 1일 횟수 ${m.times_per_day}와 다름`);
    }
    if (new Set(m.times).size !== m.times.length) err(`medications[${i}].times`, "같은 시각이 중복됨");
  });

  seed.symptoms.forEach((s, i) => {
    if (!people.has(s.profile)) err(`symptoms[${i}].profile`, `people에 없는 사람 "${s.profile}"`);
    if (resolveDate(s.started_on, today) > today) err(`symptoms[${i}].started_on`, "미래 날짜");
  });

  seed.self_reports.forEach((r, i) => {
    if (!people.has(r.profile)) err(`self_reports[${i}].profile`, `people에 없는 사람 "${r.profile}"`);
    if (!people.has(r.reported_by)) err(`self_reports[${i}].reported_by`, `people에 없는 사람 "${r.reported_by}"`);
    else if (!editors.get(r.profile)?.has(r.reported_by)) {
      err(`self_reports[${i}].reported_by`, `"${r.reported_by}"는 "${r.profile}" 프로필의 편집 권한이 없음`);
    }
    if (resolveDate(r.reported_on, today) > today) err(`self_reports[${i}].reported_on`, "미래 날짜");
  });

  // 체크 기록: 약의 복용 기간 안 예정 시각이어야 하고, 체크한 사람은 그 프로필 편집 권한이 있어야 한다(F-05, F-07-R2).
  const checked = new Set<string>();
  seed.dose_checks.forEach((c, i) => {
    const path = `dose_checks[${i}]`;
    const med = medications.get(c.medication);
    if (!med) return err(`${path}.medication`, `medications에 없는 약 "${c.medication}"`);
    const doc = documents.get(med.document);
    if (!doc) return;
    if (!people.has(c.checked_by)) return err(`${path}.checked_by`, `people에 없는 사람 "${c.checked_by}"`);
    if (!editors.get(doc.profile)?.has(c.checked_by)) {
      err(`${path}.checked_by`, `"${c.checked_by}"는 "${doc.profile}" 프로필의 편집 권한이 없음`);
    }
    const date = resolveDate(c.date, today);
    const start = resolveDate(doc.issued_on, today);
    const end = addDays(start, med.total_days - 1);
    if (date < start || date > end) err(`${path}.date`, `복용 기간(${start}~${end}) 밖`);
    if (date > today) err(`${path}.date`, "미래 날짜는 체크할 수 없음");
    if (!med.times.includes(c.time)) err(`${path}.time`, `약 "${c.medication}"의 복용 시각이 아님(${med.times.join(", ")})`);
    const id = `${c.medication}/${date}/${c.time}`;
    if (checked.has(id)) err(path, "같은 예정 시각을 두 번 체크함");
    checked.add(id);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, store: toStore(seed, today) };
}

function toStore(seed: SeedInput, today: string): DemoStore {
  const documents = new Map(seed.documents.map((d) => [d.key, d]));
  const horizon = addDays(today, DOSE_HORIZON_DAYS);

  const store: DemoStore = {
    format: 1,
    generated_on: today,
    current_user_id: userId(seed.current_user),
    users: seed.people.map((p) => ({ id: userId(p.key), display_name: p.name })),
    profiles: seed.people.map((p) => ({
      id: profileId(p.key),
      account_user_id: userId(p.key),
      display_name: p.name,
      birth_date: p.birth_date,
    })),
    profile_access: [
      // 가입 시 본인 프로필에 관리자 권한(S1-1과 같음).
      ...seed.people.map((p) => ({
        profile_id: profileId(p.key),
        user_id: userId(p.key),
        can_view: true,
        can_edit: true,
        is_manager: true,
        relation_label: null,
      })),
      ...seed.family.map((f) => ({
        profile_id: profileId(f.profile),
        user_id: userId(f.member),
        can_view: true,
        can_edit: f.preset === "view_edit",
        is_manager: false,
        relation_label: f.relation,
      })),
    ],
    documents: seed.documents.map((d) => ({
      id: `doc-${d.key}`,
      profile_id: profileId(d.profile),
      document_type: d.type,
      status: "confirmed",
      issued_at: resolveDate(d.issued_on, today),
      institution_name: d.institution,
    })),
    records: seed.documents.map((d) => ({
      id: `rec-${d.key}`,
      profile_id: profileId(d.profile),
      record_type: "prescription",
      occurred_on: resolveDate(d.issued_on, today),
      institution_name: d.institution,
      title: d.department ? `${d.department} 처방` : "처방",
      // 진료과는 M-07 ①(인쇄된 문자열 → 기준표 별칭 완전 일치)과 같게 정한다. 매칭이 안 되면 미분류.
      department_code: matchDepartment(d.department),
      department_raw: d.department ?? null,
      department_source: matchDepartment(d.department) ? "document" : null,
      user_confirmed: d.confirmed,
      source_document_id: `doc-${d.key}`,
    })),
    // 시연 사용자는 가입 때 동의 3종을 마친 것으로 둔다(S5-2 동의 상태·철회 화면). 가족의 본인 동의 요청(S4-4)은 그대로 시연한다.
    consents: MVP_CONSENT_TYPES.map((type) => ({
      id: `consent-${seed.current_user}-${type}`,
      profile_id: profileId(seed.current_user),
      granted_by_user_id: userId(seed.current_user),
      type,
      version: CONSENT_VERSIONS[type],
      granted_at: kstTimestamp(addDays(today, -30), "09:00"),
      withdrawn_at: null,
    })),
    medications: [],
    medication_schedules: [],
    medication_doses: [],
    medication_logs: [],
    symptoms: seed.symptoms.map((s, i) => ({
      id: `sym-${i + 1}`,
      profile_id: profileId(s.profile),
      body_part: s.body_part,
      severity: s.severity,
      started_on: resolveDate(s.started_on, today),
      note: s.note,
      include_in_card: s.include_in_card,
    })),
    self_reports: seed.self_reports.map((r, i) => ({
      id: `sr-${i + 1}`,
      profile_id: profileId(r.profile),
      category: r.category,
      content: r.content,
      reported_by: userId(r.reported_by),
      reported_at: kstTimestamp(resolveDate(r.reported_on, today), "09:00"),
      include_in_card: r.include_in_card,
    })),
  };

  const doseIndex = new Map<string, MedicationDose>();
  for (const m of seed.medications) {
    const doc = documents.get(m.document)!;
    const start = resolveDate(doc.issued_on, today);
    const end = addDays(start, m.total_days - 1);
    const medId = `med-${m.key}`;
    store.medications.push({
      id: medId,
      profile_id: profileId(doc.profile),
      source_record_ids: [`rec-${doc.key}`],
      source_kind: "document",
      drug_name_raw: m.drug_name,
      dose_per_time: m.dose_per_time,
      dose_unit: m.dose_unit,
      times_per_day: m.times_per_day,
      total_days: m.total_days,
      instructions_raw: m.instructions,
      // 확정 때 M-06 파서가 정하는 값(S4-2)
      is_prn: parseRegimen({ times_per_day: m.times_per_day, total_days: m.total_days, instructions_raw: m.instructions }).kind === "prn",
      course_start: start,
      expected_end_date: end,
      status: end < today ? "ended" : "active",
      // 확인일 = 처방일(서류를 그날 확인했다고 본다, F-04-R1 ③ 30일 판정 기준).
      status_confirmed_at: kstTimestamp(start, "09:00"),
    });
    const last = end < horizon ? end : horizon;
    for (const time of [...m.times].sort()) {
      const scheduleId = `sch-${m.key}-${time.replace(":", "")}`;
      store.medication_schedules.push({
        id: scheduleId,
        medication_id: medId,
        time_of_day: time,
        activated_at: kstTimestamp(start, "00:00"),
      });
      for (let d = 0; d <= daysBetween(start, last); d += 1) {
        const date = addDays(start, d);
        const dose = {
          id: `dose-${m.key}-${date}-${time.replace(":", "")}`,
          medication_id: medId,
          schedule_id: scheduleId,
          scheduled_at: kstTimestamp(date, time),
        };
        store.medication_doses.push(dose);
        doseIndex.set(`${m.key}/${date}/${time}`, dose);
      }
    }
  }

  seed.dose_checks.forEach((c, i) => {
    const date = resolveDate(c.date, today);
    const dose = doseIndex.get(`${c.medication}/${date}/${c.time}`)!;
    const med = store.medications.find((m) => m.id === dose.medication_id)!;
    const log: MedicationLog = {
      id: `log-${i + 1}`,
      profile_id: med.profile_id,
      medication_id: med.id,
      dose_id: dose.id,
      taken_at: dose.scheduled_at,
      checked_by: userId(c.checked_by),
      canceled_at: null,
    };
    store.medication_logs.push(log);
  });

  return store;
}
