// S4-2 복약 체크·취소·동기화(F-05-R3a·R4~R7, NFR-12 폴링, AC-F05-9~13, AC-F04-6·10)의 앱 쪽.
// DB 쪽(TR-7·answer_medication_recheck·stop_medication·S4-1 검토 반영)은 supabase/tests/15_med_check.test.sql.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POLL_INTERVAL_MS, startPolling } from "@/components/demo/auto-refresh";
import { MedScheduleScreen, MedsScreen } from "@/components/demo/screens/meds";
import { buildCard } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, Medication } from "@/lib/data/types";
import { kstDate } from "@/lib/date/kst";
import { canCancelLog, doseState, isCheckOpen, isTakingNow, recheckReason, scheduleStage } from "@/lib/meds/doses";
import { parseRegimen } from "@/lib/meds/regimen";

const P = "p-dad";
const noop = async () => {};
const at = (iso: string) => () => new Date(iso);

function med(id: string, patch: Partial<Medication> = {}): Medication {
  return {
    id,
    profile_id: P,
    source_record_ids: ["rec-1"],
    source_kind: "document",
    drug_name_raw: `가상약 ${id}`,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 1,
    total_days: 90,
    instructions_raw: "아침",
    is_prn: false,
    course_start: "2026-12-01",
    expected_end_date: "2027-02-28",
    status: "active",
    status_confirmed_at: "2026-12-01T09:00:00+09:00",
    ...patch,
  };
}

/** 아버지 프로필 + 편집 가족 2명(딸·아들) + 보기 전용 1명 + 무관 1명. */
function store(meds: Medication[]): DemoStore {
  return {
    format: 1,
    generated_on: "2026-12-01",
    current_user_id: "u-daughter",
    users: [
      { id: "u-dad", display_name: "아버지" },
      { id: "u-daughter", display_name: "딸" },
      { id: "u-son", display_name: "아들" },
      { id: "u-viewer", display_name: "조카" },
      { id: "u-stranger", display_name: "남" },
    ],
    profiles: [
      { id: P, account_user_id: "u-dad", display_name: "아버지", birth_date: "1950-01-01" },
      { id: "p-stranger", account_user_id: "u-stranger", display_name: "남", birth_date: "1980-01-01" },
    ],
    profile_access: [
      { profile_id: P, user_id: "u-daughter", can_view: true, can_edit: true, is_manager: false, relation_label: "딸" },
      { profile_id: P, user_id: "u-son", can_view: true, can_edit: true, is_manager: false, relation_label: "아들" },
      { profile_id: P, user_id: "u-viewer", can_view: true, can_edit: false, is_manager: false, relation_label: "조카" },
    ],
    documents: [],
    records: [
      {
        id: "rec-1",
        profile_id: P,
        record_type: "prescription",
        occurred_on: "2026-12-01",
        institution_name: "가상의원",
        title: "처방",
        department_code: "IM",
        department_raw: "내과",
        department_source: "document",
        user_confirmed: true,
        source_document_id: "doc-1",
      },
    ],
    medications: meds,
    medication_schedules: [],
    medication_doses: [],
    medication_logs: [],
    symptoms: [],
    self_reports: [],
  };
}

const repoAs = (s: DemoStore, user: string, now: string) => createMemoryRepository(s, { now: at(now), actorUserId: user });

async function expectCode(p: Promise<unknown>, code: DataAccessError["code"]) {
  await expect(p).rejects.toBeInstanceOf(DataAccessError);
  await expect(p).rejects.toMatchObject({ code });
}

const card = (s: DemoStore, iso: string) =>
  buildCard({ records: s.records, medications: s.medications, selfReports: [], symptoms: [] }, new Date(iso)).blocks;
const inA = (s: DemoStore, iso: string, id: string) => card(s, iso).a.items.some((m) => m.medication_id === id);
const reviewReason = (s: DemoStore, iso: string, id: string) => card(s, iso).a_review.items.find((m) => m.medication_id === id)?.reason;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("놓침·체크 가능·취소 가능 판정(F-05-R6·R3a)", () => {
  it("F-05-R6 놓침 = 예정 + 2시간이 지나도 취소되지 않은 체크가 없음", () => {
    const s = "2026-12-22T08:00:00+09:00";
    expect(doseState(s, false, new Date("2026-12-22T09:59:00+09:00"))).toBe("scheduled");
    expect(doseState(s, false, new Date("2026-12-22T10:00:00+09:00"))).toBe("missed");
    expect(doseState(s, true, new Date("2026-12-22T12:00:00+09:00"))).toBe("done");
  });

  it("체크는 예정 2시간 전부터(DB TR-7과 같음)", () => {
    expect(isCheckOpen("2026-12-22T10:00:00+09:00", new Date("2026-12-22T08:00:00+09:00"))).toBe(true);
    expect(isCheckOpen("2026-12-22T10:01:00+09:00", new Date("2026-12-22T08:00:00+09:00"))).toBe(false);
  });

  it("취소는 체크한 본인이 30분 안에만", () => {
    const log = { checked_by: "u-son", taken_at: "2026-12-22T08:00:00+09:00", canceled_at: null };
    expect(canCancelLog(log, "u-son", new Date("2026-12-22T08:30:00+09:00"))).toBe(true);
    expect(canCancelLog(log, "u-son", new Date("2026-12-22T08:31:00+09:00"))).toBe(false);
    expect(canCancelLog(log, "u-daughter", new Date("2026-12-22T08:10:00+09:00"))).toBe(false);
  });
});

describe("시연 저장소: 체크·취소 규칙(TR-7과 같음)", () => {
  async function scheduled() {
    const s = store([med("m1", { course_start: "2026-12-22", expected_end_date: "2026-12-26", total_days: 5 })]);
    await repoAs(s, "u-daughter", "2026-12-22T07:00:00+09:00").setMedicationSchedule("m1", ["08:00", "20:00"], false);
    const dose = (iso: string) => s.medication_doses.find((d) => d.scheduled_at === iso)!.id;
    return { s, dose };
  }

  it("AC-F05-10 체크는 checked_by = 현재 사용자, taken_at = 서버 시각(입력으로 정할 수 없음)", async () => {
    const { s, dose } = await scheduled();
    const log = await repoAs(s, "u-son", "2026-12-22T08:03:00+09:00").checkDose(dose("2026-12-22T08:00:00+09:00"));
    expect(log).toMatchObject({ checked_by: "u-son", taken_at: new Date("2026-12-22T08:03:00+09:00").toISOString(), canceled_at: null });
  });

  it("예정 2시간보다 먼 dose·복용 중이 아닌 약은 체크 불가(invalid)", async () => {
    const { s, dose } = await scheduled();
    const son = repoAs(s, "u-son", "2026-12-22T08:03:00+09:00");
    await expectCode(son.checkDose(dose("2026-12-22T20:00:00+09:00")), "invalid");
    s.medications[0].status = "stopped_by_user";
    await expectCode(son.checkDose(dose("2026-12-22T08:00:00+09:00")), "invalid");
  });

  it("AC-F05-7 취소: 다른 사람의 체크는 forbidden, 30분이 지나면 invalid, 본인 30분 안이면 canceled_at = 지금", async () => {
    const { s, dose } = await scheduled();
    const log = await repoAs(s, "u-son", "2026-12-22T08:00:00+09:00").checkDose(dose("2026-12-22T08:00:00+09:00"));
    await expectCode(repoAs(s, "u-daughter", "2026-12-22T08:10:00+09:00").cancelDoseLog(log.id), "forbidden");
    await expectCode(repoAs(s, "u-son", "2026-12-22T08:31:00+09:00").cancelDoseLog(log.id), "invalid");
    const canceled = await repoAs(s, "u-son", "2026-12-22T08:25:00+09:00").cancelDoseLog(log.id);
    expect(canceled.canceled_at).toBe(new Date("2026-12-22T08:25:00+09:00").toISOString());
  });

  it("AC-F05-4 보기 전용 사용자는 체크·재확인 답·그만두기 모두 forbidden", async () => {
    const { s, dose } = await scheduled();
    const viewer = repoAs(s, "u-viewer", "2026-12-22T08:00:00+09:00");
    await expectCode(viewer.checkDose(dose("2026-12-22T08:00:00+09:00")), "forbidden");
    await expectCode(viewer.answerRecheck("m1", true), "forbidden");
    await expectCode(viewer.stopMedication("m1"), "forbidden");
    await expectCode(repoAs(s, "u-stranger", "2026-12-22T08:00:00+09:00").stopMedication("m1"), "not_found");
  });

  it("S4-1 검토 반영: 시각을 바꾸면 취소만 된 미래 dose도 취소 기록과 함께 지움(놓침으로 남지 않음)", async () => {
    const { s, dose } = await scheduled();
    const son = repoAs(s, "u-son", "2026-12-22T18:00:00+09:00");
    const log = await son.checkDose(dose("2026-12-22T20:00:00+09:00"));
    await son.cancelDoseLog(log.id);
    await repoAs(s, "u-son", "2026-12-22T18:05:00+09:00").setMedicationSchedule("m1", ["09:00"], false);
    expect(s.medication_doses.some((d) => d.scheduled_at === "2026-12-22T20:00:00+09:00")).toBe(false);
    expect(s.medication_logs.some((l) => l.id === log.id)).toBe(false);
  });
});

describe("AC-F05-9 늦게 올린 처방", () => {
  it("AC-F05-9 12-01 처방 5일치를 12-10에 확정 → ended·dose 0·A블록 없음, 12-08 처방은 12-10 10:00 이후 슬롯만·종료 12-12", async () => {
    const s = store([
      med("old", { course_start: "2026-12-01", expected_end_date: "2026-12-05", total_days: 5 }),
      med("late", { course_start: "2026-12-08", expected_end_date: "2026-12-12", total_days: 5, times_per_day: 3, instructions_raw: "매 식후" }),
    ]);
    const repo = repoAs(s, "u-daughter", "2026-12-10T10:00:00+09:00");
    expect(await repo.setMedicationSchedule("old", ["08:00"], false)).toBe(0);
    expect(s.medications[0].status).toBe("ended");
    expect(s.medication_doses.filter((d) => d.medication_id === "old")).toHaveLength(0);
    expect(inA(s, "2026-12-10T10:00:00+09:00", "old")).toBe(false);

    const preview = parseRegimen(s.medications[1]);
    expect(await repo.setMedicationSchedule("late", preview.kind === "scheduled" ? preview.times : [], false)).toBe(8);
    const late = s.medication_doses.filter((d) => d.medication_id === "late").map((d) => d.scheduled_at).sort();
    expect(late[0]).toBe("2026-12-10T12:30:00+09:00");
    expect(s.medications[1].expected_end_date).toBe("2026-12-12");
  });
});

describe("재확인 답하기·그만두기(F-05-R4·R7)", () => {
  it("AC-F05-11 종료 예정일 12-20인 약은 KST 12-21 00:01(UTC 12-20 15:01)에 예약 작업 전이라도 재확인 요청이 보인다", () => {
    const now = new Date("2026-12-20T15:01:00Z");
    const today = kstDate(now);
    expect(today).toBe("2026-12-21");
    const m = med("m", { course_start: "2026-12-14", expected_end_date: "2026-12-20", status: "active" });
    expect(recheckReason(m, today)).toBe("past_end");
    const out = renderToStaticMarkup(
      <MedsScreen
        selected={{ profile: { id: P, account_user_id: "u-dad", display_name: "아버지", birth_date: "1950-01-01" }, is_self: false, can_edit: true, relation_label: "딸" }}
        today={today}
        now={now.toISOString()}
        userId="u-daughter"
        doses={[]}
        medications={[m]}
        notice={null}
        checkDose={noop}
        cancelDose={noop}
        answerRecheck={noop}
      />,
    );
    expect(out).toContain(ko.demo.meds.recheckTitle);
    expect(out).toContain(ko.demo.meds.recheckPastEnd("2026-12-20"));
    expect(out).toContain(`>${ko.demo.meds.recheckYes}</button>`);
    expect(out).toContain(`>${ko.demo.meds.recheckNo}</button>`);
  });

  it("AC-F05-13 종료 예정일이 지난 약에 \"예\" → expected_end_date null, status_confirmed_at 갱신, 경과 30일에 다시 재확인", async () => {
    const s = store([med("m", { course_start: "2026-12-14", expected_end_date: "2026-12-20", total_days: 7, status: "unknown" })]);
    s.medication_schedules.push({ id: "sch-m", medication_id: "m", time_of_day: "08:00", activated_at: "2026-12-14T00:00:00+09:00" });
    const m = await repoAs(s, "u-daughter", "2026-12-21T10:00:00+09:00").answerRecheck("m", true);
    expect(m).toMatchObject({ status: "active", expected_end_date: null, status_confirmed_at: new Date("2026-12-21T10:00:00+09:00").toISOString() });
    // 장기 복용: 앞으로 30일치(12-22~01-19) dose를 다시 채움
    expect(s.medication_doses).toHaveLength(29);
    expect(recheckReason(m, "2027-01-19")).toBeNull();
    expect(recheckReason(m, "2027-01-20")).toBe("periodic");
    expect(s.audit_logs?.map((a) => a.action)).toEqual(["medication_recheck_yes"]);
  });

  it("\"아니오\": 종료 예정일이 지났으면 ended, 주기 재확인이면 stopped_by_user(미래 dose 삭제)", async () => {
    const s = store([
      med("past", { course_start: "2026-12-01", expected_end_date: "2026-12-10", total_days: 10 }),
      med("long", { status_confirmed_at: "2026-11-01T09:00:00+09:00", course_start: "2026-11-01" }),
    ]);
    const repo = repoAs(s, "u-daughter", "2026-12-11T10:00:00+09:00");
    expect((await repo.answerRecheck("past", false)).status).toBe("ended");
    await repoAs(s, "u-daughter", "2026-12-11T07:00:00+09:00").setMedicationSchedule("long", ["08:00"], false);
    expect((await repo.answerRecheck("long", false)).status).toBe("stopped_by_user");
    expect(s.medication_doses.filter((d) => d.medication_id === "long" && d.scheduled_at > "2026-12-11T10")).toHaveLength(0);
    await expectCode(repo.answerRecheck("long", true), "invalid"); // 끝난 약은 다시 답하지 않음
  });

  it("AC-F05-12 그만두기: 체크 없는 미래 dose 0건, 체크된 과거 기록은 남음, 화면에 그만두기 버튼", async () => {
    const s = store([med("m", { course_start: "2026-12-14", expected_end_date: "2027-01-12", total_days: 30 })]);
    await repoAs(s, "u-daughter", "2026-12-14T07:00:00+09:00").setMedicationSchedule("m", ["08:00"], false);
    await repoAs(s, "u-son", "2026-12-14T08:05:00+09:00").checkDose(s.medication_doses[0].id);
    const repo = repoAs(s, "u-daughter", "2026-12-16T12:00:00+09:00");
    const detail = await repo.getMedication("m");
    const out = renderToStaticMarkup(
      <MedScheduleScreen
        detail={detail}
        preview={parseRegimen(detail.medication)}
        stage={scheduleStage(detail.medication, detail.schedules.length, "2026-12-16")}
        planned={[]}
        notice={null}
        setSchedule={noop}
        logPrn={noop}
        stop={noop}
      />,
    );
    expect(out).toContain(`>${ko.demo.schedule.stop}</button>`);
    expect((await repo.stopMedication("m")).status).toBe("stopped_by_user");
    expect(s.medication_doses.filter((d) => d.scheduled_at >= "2026-12-16T12")).toHaveLength(0);
    expect(s.medication_doses).toHaveLength(3); // 12-14·15·16 08:00(지난 것)
    expect(s.medication_logs).toHaveLength(1);
    expect(s.audit_logs?.at(-1)?.action).toBe("medication_stopped");
  });
});

describe("카드와 재확인(AC-F04-6·10)", () => {
  it("AC-F04-6 복용 상태가 unknown인 약은 A블록에 없고 \"확인 필요 약\" 영역에만", () => {
    const s = store([med("u", { course_start: "2026-12-01", expected_end_date: "2026-12-10", total_days: 10, status: "unknown" })]);
    expect(inA(s, "2026-12-11T12:00:00+09:00", "u")).toBe(false);
    expect(reviewReason(s, "2026-12-11T12:00:00+09:00", "u")).toBe("unknown");
    expect(isTakingNow(s.medications[0], "2026-12-11")).toBe(false);
  });

  it("AC-F04-10 90일 약을 1일에 확정: 30일째 A, 31일째 확인 필요, 31일째 \"예\" 뒤 45일째 다시 A", async () => {
    const s = store([med("long")]);
    expect(inA(s, "2026-12-30T12:00:00+09:00", "long")).toBe(true);
    expect(reviewReason(s, "2026-12-31T12:00:00+09:00", "long")).toBe("reconfirm");
    await repoAs(s, "u-son", "2026-12-31T12:00:00+09:00").answerRecheck("long", true);
    expect(s.medications[0].expected_end_date).toBe("2027-02-28"); // 주기 재확인은 종료 예정일을 그대로 둠
    expect(inA(s, "2027-01-14T12:00:00+09:00", "long")).toBe(true);
  });
});

describe("NFR-12 두 계정 동기화(3초 폴링)", () => {
  it("폴링은 화면이 보이고 연결돼 있을 때만 3초마다, 멈추면 더 부르지 않는다", () => {
    vi.useFakeTimers();
    const doc = { visibilityState: "visible" };
    const nav = { onLine: true };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("navigator", nav);
    const refresh = vi.fn();
    const stop = startPolling(refresh);
    expect(POLL_INTERVAL_MS).toBe(3000);
    vi.advanceTimersByTime(2999);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    doc.visibilityState = "hidden";
    vi.advanceTimersByTime(3000);
    nav.onLine = false;
    doc.visibilityState = "visible";
    vi.advanceTimersByTime(3000);
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
    nav.onLine = true;
    vi.advanceTimersByTime(9000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("2계정 같은 상태 5초 안 반영(폴링 5회): 딸의 체크·취소가 아들 화면의 다음 폴링(3초)에 보인다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T07:59:00+09:00"));
    vi.stubGlobal("document", { visibilityState: "visible" });
    vi.stubGlobal("navigator", { onLine: true });
    const s = store([med("m1", { course_start: "2026-12-22", expected_end_date: "2026-12-26", total_days: 5 })]);
    const clock = () => new Date(Date.now());
    const daughter = createMemoryRepository(s, { now: clock, actorUserId: "u-daughter" });
    const son = createMemoryRepository(s, { now: clock, actorUserId: "u-son" });
    await daughter.setMedicationSchedule("m1", ["08:00"], false);
    const doseId = s.medication_doses[0].id;

    // 아들 화면: 폴링마다 서버에서 다시 읽은 상태(체크한 사람 이름 또는 null)를 기록한다
    let seen: { state: string | null; at: number } = { state: null, at: Date.now() };
    const stop = startPolling(() => {
      void son.listDosesOn(P, "2026-12-22").then((rows) => {
        const log = rows.find((r) => r.dose.id === doseId)?.log ?? null;
        const state = log ? log.checked_by_name : null;
        if (state !== seen.state) seen = { state, at: Date.now() };
      });
    });

    const delays: number[] = [];
    let logId = "";
    for (let round = 0; round < 5; round += 1) {
      const changedAt = Date.now();
      let expected: string | null;
      if (round % 2 === 0) {
        logId = (await daughter.checkDose(doseId)).id;
        expected = "딸";
      } else {
        await daughter.cancelDoseLog(logId);
        expected = null;
      }
      // 다음 폴링까지 1초씩 진행하며 아들 화면에 반영됐는지 본다(최대 5초)
      for (let t = 0; t < 5 && seen.state !== expected; t += 1) await vi.advanceTimersByTimeAsync(1000);
      expect(seen.state).toBe(expected);
      delays.push(seen.at - changedAt);
      await vi.advanceTimersByTimeAsync(500);
    }
    stop();
    expect(delays).toHaveLength(5);
    expect(Math.max(...delays)).toBeLessThanOrEqual(5000);
  });
});
