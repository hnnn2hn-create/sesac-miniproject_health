// S4-1 용법 파서와 예정 시각 생성(PRD F-05-R1~R4, M-06): 순수 함수, 메모리 저장소(시연), 화면.
// DB 쪽(set_medication_schedule·extend_doses·status 정리·RLS 계정 교차)은 supabase/tests/14_med_schedule.test.sql.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MedScheduleScreen, MedsScreen } from "@/components/demo/screens/meds";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, Medication } from "@/lib/data/types";
import { kstDate } from "@/lib/date/kst";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { isTakingNow, planDoses, recheckReason, scheduleStage } from "@/lib/meds/doses";
import { DEFAULT_TIMES, normalizeScheduleTimes, parseRegimen, type RegimenInput } from "@/lib/meds/regimen";

const rx = (instructions_raw: string | null, times_per_day: number | null = null, total_days: number | null = 5): RegimenInput => ({
  instructions_raw,
  times_per_day,
  total_days,
});

describe("M-06 용법 파서(F-05-R1·R1a·R2)", () => {
  it("F-05-R1a 1~4회는 고정 기본 시각(KST)", () => {
    expect(DEFAULT_TIMES).toEqual({
      1: ["08:00"],
      2: ["08:00", "18:30"],
      3: ["08:00", "12:30", "18:30"],
      4: ["08:00", "12:30", "18:30", "22:00"],
    });
    for (const n of [1, 2, 3, 4] as const) {
      expect(parseRegimen(rx("식후 30분", n))).toEqual({
        kind: "scheduled",
        times_per_day: n,
        times: DEFAULT_TIMES[n],
        total_days: 5,
        times_from: "default",
      });
    }
  });

  it("처방 칸이 비어 있으면 용법 문구의 1일 횟수를 읽는다", () => {
    const count = (t: string) => {
      const r = parseRegimen(rx(t));
      return r.kind === "scheduled" ? r.times_per_day : r.kind;
    };
    expect(count("1일 3회 식후 30분")).toBe(3);
    expect(count("하루 2번")).toBe(2);
    expect(count("하루 세 번 복용")).toBe(3);
    expect(count("일 1회")).toBe(1);
    expect(count("１일 ２회")).toBe(2); // 전각
    expect(count("1日3回")).toBe(3);
    expect(count("TID p.c.")).toBe(3);
    expect(count("bid")).toBe(2);
    expect(count("매 식후 30분")).toBe(3);
  });

  it("용법 문구의 때(아침·점심·저녁·취침)가 횟수와 맞으면 그 때의 기본 시각을 쓴다", () => {
    expect(parseRegimen(rx("저녁 식후 30분", 1))).toMatchObject({ times: ["18:30"], times_from: "instructions" });
    expect(parseRegimen(rx("아침·저녁 식후 30분", 2))).toMatchObject({ times: ["08:00", "18:30"], times_from: "instructions" });
    expect(parseRegimen(rx("아침, 취침 전", 2))).toMatchObject({ times: ["08:00", "22:00"], times_from: "instructions" });
    expect(parseRegimen(rx("자기 전", 1))).toMatchObject({ times: ["22:00"] });
    // 처방 칸이 없으면 때의 개수가 횟수
    expect(parseRegimen(rx("아침 저녁"))).toMatchObject({ kind: "scheduled", times_per_day: 2, times: ["08:00", "18:30"] });
    // 때의 개수가 횟수와 다르면 기본 시각
    expect(parseRegimen(rx("아침 식후", 3))).toMatchObject({ times: DEFAULT_TIMES[3], times_from: "default" });
  });

  it("AC-F05-14 F-05-R2 필요 시(PRN) 용법은 정시 일정을 만들지 않는다", () => {
    for (const t of ["필요 시 1정", "필요시", "필요할 때 복용", "통증 시 1정", "두통시", "열이 날 때", "발열 시 복용", "PRN", "p.r.n.", "아플 때", "증상 있을 때"]) {
      expect(parseRegimen(rx(t, 1)), t).toEqual({ kind: "prn", total_days: 5 });
    }
    // 때를 말하는 "시"는 PRN이 아니다
    expect(parseRegimen(rx("취침 시", 1)).kind).toBe("scheduled");
    expect(parseRegimen(rx("식후 30분", 1)).kind).toBe("scheduled");
  });

  it("F-05-R1 해석할 수 없으면 일정을 만들지 않고 직접 설정(이유 포함)", () => {
    expect(parseRegimen(rx("식후 30분"))).toEqual({ kind: "manual", reason: "unknown_frequency", times_per_day: null, total_days: 5 });
    expect(parseRegimen(rx(null))).toMatchObject({ kind: "manual", reason: "unknown_frequency" });
    expect(parseRegimen(rx("1일 5회", null))).toMatchObject({ kind: "manual", reason: "many_times", times_per_day: 5 });
    expect(parseRegimen(rx("식후", 6))).toMatchObject({ kind: "manual", reason: "many_times" });
    expect(parseRegimen(rx("1일 2회", 3))).toMatchObject({ kind: "manual", reason: "conflict", times_per_day: 3 });
    for (const t of ["격일 1회", "주 2회", "주 한 번", "일주일에 1번", "3일마다 1정", "매주 월요일"]) {
      expect(parseRegimen(rx(t, 1)), t).toMatchObject({ kind: "manual", reason: "non_daily" });
    }
    // "1주일분"은 기간이지 매일이 아닌 용법이 아니다
    expect(parseRegimen(rx("1일 1회 1주일분", 1)).kind).toBe("scheduled");
  });

  it("총 일수: 처방 칸 → 문구의 N일분·N일간, 없으면 null", () => {
    expect(parseRegimen(rx("1일 1회 7일분", 1, null))).toMatchObject({ total_days: 7 });
    expect(parseRegimen(rx("1일 1회 14일간", 1, null))).toMatchObject({ total_days: 14 });
    expect(parseRegimen(rx("1일 1회 7일분", 1, 3))).toMatchObject({ total_days: 3 });
    expect(parseRegimen(rx("1일 1회", 1, null))).toMatchObject({ total_days: null });
  });

  it("미리보기에서 고친 시각: 빈 칸 버림·정렬, 형식·중복·개수 오류는 null", () => {
    expect(normalizeScheduleTimes(["18:30", "", "08:00"])).toEqual(["08:00", "18:30"]);
    expect(normalizeScheduleTimes(["08:00:00"])).toEqual(["08:00"]);
    expect(normalizeScheduleTimes([])).toBeNull();
    expect(normalizeScheduleTimes(["", " "])).toBeNull();
    expect(normalizeScheduleTimes(["24:00"])).toBeNull();
    expect(normalizeScheduleTimes(["8:00"])).toBeNull();
    expect(normalizeScheduleTimes(["08:00", "08:00"])).toBeNull();
    expect(normalizeScheduleTimes(["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"])).toBeNull();
    expect(normalizeScheduleTimes([1 as unknown])).toBeNull();
  });
});

const T3 = ["08:00", "12:30", "18:30"];

describe("예정 시각 생성 planDoses(F-05-R3)", () => {
  it("AC-F05-1 1일 3회 5일(처방일 = 오늘)을 첫 복용 시각 전에 확인하면 15건", () => {
    const plan = planDoses({ course_start: "2026-12-22", expected_end_date: "2026-12-26", times: T3 }, new Date("2026-12-22T07:00:00+09:00"));
    expect(plan).toHaveLength(15);
    expect(plan[0]).toEqual({ date: "2026-12-22", time: "08:00", scheduled_at: "2026-12-22T08:00:00+09:00" });
    expect(plan.at(-1)?.scheduled_at).toBe("2026-12-26T18:30:00+09:00");
  });

  it("AC-F05-1 첫 복용 시각 뒤에 확인하면 지난 슬롯을 뺀 수만", () => {
    const plan = planDoses({ course_start: "2026-12-22", expected_end_date: "2026-12-26", times: T3 }, new Date("2026-12-22T09:00:00+09:00"));
    expect(plan).toHaveLength(14);
    expect(plan[0].time).toBe("12:30");
  });

  it("F-05-R3 늦게 올린 처방: course_start가 과거여도 확인 시각 이후 슬롯만", () => {
    const plan = planDoses({ course_start: "2026-12-20", expected_end_date: "2026-12-24", times: T3 }, new Date("2026-12-22T13:00:00+09:00"));
    expect(plan.map((p) => p.scheduled_at)[0]).toBe("2026-12-22T18:30:00+09:00");
    expect(plan).toHaveLength(1 + 2 * 3);
  });

  it("F-05-R3 처방일이 미래면 그 날부터", () => {
    const plan = planDoses({ course_start: "2026-12-24", expected_end_date: "2026-12-24", times: ["08:00"] }, new Date("2026-12-22T09:00:00+09:00"));
    expect(plan.map((p) => p.date)).toEqual(["2026-12-24"]);
  });

  it("F-05-R3 30일 넘는 처방·종료일 없는 약은 30일치만", () => {
    const now = new Date("2026-12-22T07:00:00+09:00");
    const long = planDoses({ course_start: "2026-12-22", expected_end_date: "2027-03-21", times: ["08:00"] }, now);
    expect(long).toHaveLength(30);
    expect(long.at(-1)?.date).toBe("2027-01-20");
    expect(planDoses({ course_start: "2026-12-22", expected_end_date: null, times: ["08:00", "18:30"] }, now)).toHaveLength(60);
  });

  it("F-05-R3 종료 예정일이 오늘(KST)보다 앞이면 dose 없음, 오늘이면 남은 슬롯", () => {
    const now = new Date("2026-12-22T10:00:00+09:00");
    expect(planDoses({ course_start: "2026-12-15", expected_end_date: "2026-12-21", times: T3 }, now)).toEqual([]);
    expect(planDoses({ course_start: "2026-12-15", expected_end_date: "2026-12-22", times: T3 }, now)).toHaveLength(2);
  });

  it("AC-F05-8 KST 경계: UTC 12-21 22:30(KST 12-22 07:30)에 확인하면 12-22 08:00부터", () => {
    const now = new Date("2026-12-21T22:30:00Z");
    expect(kstDate(now)).toBe("2026-12-22");
    const plan = planDoses({ course_start: "2026-12-22", expected_end_date: "2026-12-22", times: T3 }, now);
    expect(plan.map((p) => p.scheduled_at)).toEqual([
      "2026-12-22T08:00:00+09:00",
      "2026-12-22T12:30:00+09:00",
      "2026-12-22T18:30:00+09:00",
    ]);
    // UTC 날짜(12-21)로 잘못 계산하면 12-21 슬롯이 생겼을 것이다
    expect(plan.some((p) => p.date === "2026-12-21")).toBe(false);
  });
});

const med = (patch: Partial<Medication>): Medication => ({
  id: "m",
  profile_id: "p",
  source_record_ids: ["r"],
  source_kind: "document",
  drug_name_raw: "가상약",
  dose_per_time: 1,
  dose_unit: "정",
  times_per_day: 1,
  total_days: 90,
  instructions_raw: "아침",
  is_prn: false,
  course_start: "2026-11-01",
  expected_end_date: "2027-01-29",
  status: "active",
  status_confirmed_at: "2026-11-01T09:00:00+09:00",
  ...patch,
});

describe("재확인 판정(F-05-R4·R7)", () => {
  it("AC-F05-5 종료 예정일이 지난 약은 다음 날(KST) 저장된 status를 기다리지 않고 재확인, 복용 중에서 빠짐", () => {
    const m = med({ course_start: "2026-12-17", expected_end_date: "2026-12-21", status_confirmed_at: "2026-12-17T09:00:00+09:00" });
    expect(recheckReason(m, "2026-12-21")).toBeNull();
    expect(isTakingNow(m, "2026-12-21")).toBe(true);
    expect(recheckReason(m, "2026-12-22")).toBe("past_end");
    expect(isTakingNow(m, "2026-12-22")).toBe(false);
    // 00:05 작업 뒤(unknown)에도 재확인
    expect(recheckReason({ ...m, status: "unknown" }, "2026-12-22")).toBe("past_end");
    expect(recheckReason({ ...m, status: "ended" }, "2026-12-22")).toBeNull();
  });

  it("AC-F05-6 90일 처방 약의 status_confirmed_at이 31일 전이면 재확인, 복용 중(A블록)에서 빠짐", () => {
    const m = med({ status_confirmed_at: "2026-11-21T09:00:00+09:00" });
    expect(recheckReason(m, "2026-12-22")).toBe("periodic"); // 31일
    expect(isTakingNow(m, "2026-12-22")).toBe(false);
  });

  it("F-05-R7 경계: 경과일 29는 그대로, 30부터 재확인(KST 날짜 기준)", () => {
    // UTC 11-21 15:30 = KST 11-22 00:30 → KST 날짜 11-22
    const m = med({ status_confirmed_at: "2026-11-21T15:30:00Z" });
    expect(recheckReason(m, "2026-12-21")).toBeNull(); // 29일
    expect(recheckReason(m, "2026-12-22")).toBe("periodic"); // 30일
  });

  it("일정 단계: 확인 전·정시·PRN·끝난 약", () => {
    expect(scheduleStage(med({}), 0, "2026-12-22")).toBe("pending");
    expect(scheduleStage(med({}), 2, "2026-12-22")).toBe("scheduled");
    expect(scheduleStage(med({ is_prn: true }), 0, "2026-12-22")).toBe("prn");
    expect(scheduleStage(med({ status: "ended" }), 0, "2026-12-22")).toBe("closed");
    expect(scheduleStage(med({ expected_end_date: "2026-12-21" }), 0, "2026-12-22")).toBe("closed");
  });
});

// ── 시연 저장소: 시드의 김지은 프로필에 미리보기 확인 전 약 2개(아목시실린 1일 3회 5일, 아세트아미노펜 통증 시) ──

const TODAY = "2026-12-22";
const at = (iso: string) => () => new Date(iso);

function demoStore(mutate: (s: SeedInput) => void = () => {}): DemoStore {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  mutate(seed);
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.store;
}

async function expectCode(p: Promise<unknown>, code: DataAccessError["code"]) {
  await expect(p).rejects.toBeInstanceOf(DataAccessError);
  await expect(p).rejects.toMatchObject({ code });
}

describe("시연 저장소 일정 확인(set_medication_schedule과 같은 규칙)", () => {
  it("AC-F05-2 미리보기를 확인하지 않은 약은 오늘의 복약에 0건", async () => {
    const repo = createMemoryRepository(demoStore(), { now: at("2026-12-22T07:00:00+09:00") });
    const doses = await repo.listDosesOn("p-jieun", TODAY);
    expect(doses.filter((d) => d.medication.id === "med-amoxicillin")).toHaveLength(0);
    expect((await repo.getMedication("med-amoxicillin")).schedules).toHaveLength(0);
  });

  it("AC-F05-1 확인하면 dose가 생기고 각각 출처 처방에 닿는다(처방일 어제·5일 → 오늘 08:00 전 확인 시 4일×3)", async () => {
    const store = demoStore();
    const repo = createMemoryRepository(store, { now: at("2026-12-22T07:00:00+09:00") });
    const { medication } = await repo.getMedication("med-amoxicillin");
    const preview = parseRegimen(medication);
    expect(preview).toMatchObject({ kind: "scheduled", times: T3 });
    const n = await repo.setMedicationSchedule("med-amoxicillin", preview.kind === "scheduled" ? preview.times : [], false);
    expect(n).toBe(12); // course_start 12-21 ~ 12-25, 12-21은 이미 지남
    const doses = store.medication_doses.filter((d) => d.medication_id === "med-amoxicillin");
    expect(doses).toHaveLength(12);
    for (const d of doses) {
      const m = store.medications.find((x) => x.id === d.medication_id)!;
      expect(store.records.some((r) => m.source_record_ids.includes(r.id) && r.record_type === "prescription")).toBe(true);
    }
    expect((await repo.listDosesOn("p-jieun", TODAY)).filter((d) => d.medication.id === "med-amoxicillin")).toHaveLength(3);
    expect(store.audit_logs?.filter((a) => a.action === "medication_schedule_set")).toHaveLength(1);
  });

  it("AC-F05-8 KST 07:30(UTC 전날 22:30)에 오늘의 복약을 열면 KST 날짜의 일정이 보인다", async () => {
    const now = new Date("2026-12-21T22:30:00Z");
    const repo = createMemoryRepository(demoStore(), { now: () => now });
    await repo.setMedicationSchedule("med-amoxicillin", T3, false);
    const today = kstDate(now);
    expect(today).toBe("2026-12-22");
    const doses = (await repo.listDosesOn("p-jieun", today)).filter((d) => d.medication.id === "med-amoxicillin");
    expect(doses.map((d) => d.dose.scheduled_at)).toEqual([
      "2026-12-22T08:00:00+09:00",
      "2026-12-22T12:30:00+09:00",
      "2026-12-22T18:30:00+09:00",
    ]);
  });

  it("AC-F05-14 필요 시 약: 확인해도 dose 0행, 수동 기록은 여러 번 가능", async () => {
    const store = demoStore();
    const repo = createMemoryRepository(store, { now: at("2026-12-22T10:00:00+09:00") });
    const { medication } = await repo.getMedication("med-acetaminophen");
    expect(parseRegimen(medication).kind).toBe("prn");
    expect(medication.is_prn).toBe(true); // S4-2: 확정 때 파서 결과로 저장
    await expectCode(repo.setMedicationSchedule("med-acetaminophen", ["08:00"], true), "invalid");
    await expectCode(repo.setMedicationSchedule("med-acetaminophen", ["08:00"], false), "invalid"); // 저장값과 다른 PRN 여부는 거부
    expect(await repo.setMedicationSchedule("med-acetaminophen", [], true)).toBe(0);
    expect(store.medication_doses.filter((d) => d.medication_id === "med-acetaminophen")).toHaveLength(0);
    await repo.logPrnDose("med-acetaminophen");
    await repo.logPrnDose("med-acetaminophen");
    const detail = await repo.getMedication("med-acetaminophen");
    expect(detail.medication.is_prn).toBe(true);
    expect(detail.prn_logs).toHaveLength(2);
    expect(detail.prn_logs.every((l) => l.dose_id === null && l.checked_by_name === "김지은")).toBe(true);
    await expectCode(repo.logPrnDose("med-loratadine"), "invalid"); // 정시 약은 예정 시각에 체크
  });

  it("F-05-R3 시각 바꾸기: 체크된 dose는 남고 체크 없는 미래 dose만 새 시각으로", async () => {
    const store = demoStore();
    const first = createMemoryRepository(store, { now: at("2026-12-22T07:00:00+09:00") });
    await first.setMedicationSchedule("med-amoxicillin", T3, false);
    const checkedDose = store.medication_doses.find((d) => d.scheduled_at === "2026-12-22T08:00:00+09:00" && d.medication_id === "med-amoxicillin")!;
    await first.checkDose(checkedDose.id);
    const later = createMemoryRepository(store, { now: at("2026-12-22T09:00:00+09:00") });
    const created = await later.setMedicationSchedule("med-amoxicillin", ["20:00", "08:00"], false);
    // 12-22 20:00 + 12-23~25 × 2 = 7
    expect(created).toBe(7);
    const doses = store.medication_doses.filter((d) => d.medication_id === "med-amoxicillin");
    expect(doses).toHaveLength(8);
    expect(doses.some((d) => d.id === checkedDose.id)).toBe(true);
    expect((await later.getMedication("med-amoxicillin")).schedules.map((s) => s.time_of_day)).toEqual(["08:00", "20:00"]);
  });

  it("F-05-R3 종료 예정일이 지난 약을 확인하면 dose 없이 ended", async () => {
    const store = demoStore();
    const repo = createMemoryRepository(store, { now: at("2026-12-27T09:00:00+09:00") }); // 아목시실린 종료 12-25
    expect(await repo.setMedicationSchedule("med-amoxicillin", T3, false)).toBe(0);
    expect(store.medications.find((m) => m.id === "med-amoxicillin")?.status).toBe("ended");
    await expectCode(repo.setMedicationSchedule("med-amoxicillin", T3, false), "invalid");
  });

  it("권한: 보기 전용·무관 계정은 일정 확인·PRN 기록 불가, 잘못된 시각은 invalid", async () => {
    const store = demoStore((s) => {
      s.family.push({ profile: "jieun", member: "youngsoo", relation: "아버지", preset: "view" });
      s.current_user = "youngsoo";
    });
    const viewer = createMemoryRepository(store, { now: at("2026-12-22T07:00:00+09:00") });
    await expectCode(viewer.setMedicationSchedule("med-amoxicillin", T3, false), "forbidden");
    await expectCode(viewer.logPrnDose("med-acetaminophen"), "forbidden");
    const stranger = createMemoryRepository(demoStore((s) => (s.current_user = "jihun")), { now: at("2026-12-22T07:00:00+09:00") });
    await expectCode(stranger.setMedicationSchedule("med-amoxicillin", T3, false), "not_found");
    const owner = createMemoryRepository(demoStore(), { now: at("2026-12-22T07:00:00+09:00") });
    await expectCode(owner.setMedicationSchedule("med-amoxicillin", ["08:00", "08:00"], false), "invalid");
    await expectCode(owner.setMedicationSchedule("med-amoxicillin", [], false), "invalid");
  });
});

describe("체크(시연 저장소, AC-F05-3·4·7)", () => {
  it("AC-F05-3 같은 일정을 두 계정이 체크하면 기록 1건, 두 번째는 \"이미 체크됨\"", async () => {
    const store = demoStore();
    const jieun = createMemoryRepository(store, { now: at("2026-12-22T08:01:00+09:00") });
    const pending = (await jieun.listDosesOn("p-youngsoo", TODAY)).find((d) => d.log === null)!;
    await jieun.checkDose(pending.dose.id);
    store.current_user_id = "u-jihun";
    const jihun = createMemoryRepository(store, { now: at("2026-12-22T08:01:00+09:00") });
    await expect(jihun.checkDose(pending.dose.id)).rejects.toMatchObject({ code: "already_checked", message: "이미 체크됨(김지은)" });
    expect(store.medication_logs.filter((l) => l.dose_id === pending.dose.id && l.canceled_at === null)).toHaveLength(1);
  });

  it("AC-F05-4 보기 전용 사용자의 체크는 거부", async () => {
    const store = demoStore((s) => {
      s.family[0].preset = "view";
      s.dose_checks = s.dose_checks.filter((c) => c.checked_by !== "jieun");
      s.self_reports = s.self_reports.filter((r) => r.reported_by !== "jieun");
    });
    const repo = createMemoryRepository(store, { now: at("2026-12-22T08:01:00+09:00") });
    const pending = (await repo.listDosesOn("p-youngsoo", TODAY)).find((d) => d.log === null)!;
    await expectCode(repo.checkDose(pending.dose.id), "forbidden");
  });

  it("AC-F05-7 체크한 사람이 25분 뒤 취소하면 다른 계정 화면에서 예정으로 돌아가고 다시 체크할 수 있다", async () => {
    const store = demoStore();
    const spouse = createMemoryRepository(store, { now: at("2026-12-22T08:00:00+09:00") });
    const pending = (await spouse.listDosesOn("p-youngsoo", TODAY)).find((d) => d.log === null)!;
    const log = await spouse.checkDose(pending.dose.id);
    await createMemoryRepository(store, { now: at("2026-12-22T08:25:00+09:00") }).cancelDoseLog(log.id);
    store.current_user_id = "u-jihun";
    const other = createMemoryRepository(store, { now: at("2026-12-22T08:26:00+09:00") });
    expect((await other.listDosesOn("p-youngsoo", TODAY)).find((d) => d.dose.id === pending.dose.id)?.log).toBeNull();
    await expect(other.checkDose(pending.dose.id)).resolves.toMatchObject({ checked_by: "u-jihun" });
  });
});

describe("화면(SCR-10·11)", () => {
  const html = (el: React.ReactElement) => renderToStaticMarkup(el);
  const noop = async () => {};

  it("일정 미리보기: 기본 시각이 채워진 시각 칸 3개, 생길 dose 수, 확인 버튼", async () => {
    const store = demoStore();
    const now = new Date("2026-12-22T07:00:00+09:00");
    const repo = createMemoryRepository(store, { now: () => now });
    const detail = await repo.getMedication("med-amoxicillin");
    const preview = parseRegimen(detail.medication);
    const planned = planDoses({ ...detail.medication, times: T3 }, now);
    const out = html(
      <MedScheduleScreen
        detail={detail}
        preview={preview}
        stage={scheduleStage(detail.medication, 0, TODAY)}
        planned={planned}
        notice={null}
        setSchedule={noop}
        logPrn={noop}

        stop={noop}
      />,
    );
    expect(out).toContain(ko.demo.schedule.previewTitle);
    expect(out.match(/type="time"/g)).toHaveLength(3);
    for (const t of T3) expect(out).toContain(`value="${t}"`);
    expect(out).toContain(ko.demo.schedule.willCreate(12, "2026-12-22"));
    expect(out).toContain(`>${ko.demo.schedule.confirm}</button>`);
  });

  it("AC-F05-14 PRN: 시각 칸 없이 수동 기록 버튼(확정 때 PRN으로 저장된 약)", async () => {
    const store = demoStore();
    const repo = createMemoryRepository(store, { now: at("2026-12-22T10:00:00+09:00") });
    const render = async () => {
      const detail = await repo.getMedication("med-acetaminophen");
      return html(
        <MedScheduleScreen
          detail={detail}
          preview={parseRegimen(detail.medication)}
          stage={scheduleStage(detail.medication, detail.schedules.length, TODAY)}
          planned={[]}
          notice={null}
          setSchedule={noop}
          logPrn={noop}

          stop={noop}
        />,
      );
    };
    const before = await render();
    expect(before).toContain(`>${ko.demo.schedule.prnLog}</button>`);
    expect(before).not.toContain('type="time"');
    await repo.logPrnDose("med-acetaminophen");
    const after = await render();
    expect(after).toContain(`>${ko.demo.schedule.prnLog}</button>`);
    expect(after).toContain("김지은");
  });

  it("AC-F05-5·6 오늘의 복약에 재확인 요청과 일정 확인 필요 표시", async () => {
    const store = demoStore();
    const repo = createMemoryRepository(store, { now: at("2026-12-22T10:00:00+09:00") });
    const selected = await repo.getProfile("p-jieun");
    const meds = (await repo.listMedications("p-jieun")).concat([
      med({ id: "m-past", drug_name_raw: "가상종료약", course_start: "2026-12-17", expected_end_date: "2026-12-21" }),
      med({ id: "m-long", drug_name_raw: "가상장기약", status_confirmed_at: "2026-11-21T09:00:00+09:00" }),
    ]);
    const out = html(
      <MedsScreen
        selected={selected}
        now="2026-12-22T10:00:00+09:00"
        userId="u-jieun"
        answerRecheck={noop}
        today={TODAY}
        doses={[]}
        medications={meds}
        notice={null}
        checkDose={noop}
        cancelDose={noop}
        stages={{ "med-amoxicillin": "pending", "med-acetaminophen": "pending" }}
      />,
    );
    expect(out).toContain(ko.demo.meds.recheckTitle);
    expect(out).toContain(ko.demo.meds.recheckPastEnd("2026-12-21"));
    expect(out).toContain(ko.demo.meds.recheckPeriodic);
    expect(out).toContain(ko.demo.meds.needsSchedule);
  });
});
