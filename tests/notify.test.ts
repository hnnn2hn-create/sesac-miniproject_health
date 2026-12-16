// S4-5 웹 푸시 알림(F-15, M-09). 시각은 모두 가짜 시계로 넘긴다. DB 쪽(후보·권한·중복 방지·트리거)은 supabase/tests/17_push.test.sql.
import { describe, expect, it } from "vitest";
import { BANNED_PHRASES, NOTIFICATION_IMPERATIVE, NOTIFICATION_PLACEHOLDERS } from "@/lib/copy/banned-phrases";
import { ko } from "@/lib/copy/ko";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, Medication } from "@/lib/data/types";
import {
  buildPayload,
  deferPastQuiet,
  dueAt,
  isQuietTime,
  renderTemplate,
  slotOf,
  type NotifyCandidate,
  type TemplateId,
} from "@/lib/notify/rules";
import { isAllowedPushEndpoint, MAX_PUSH_SUBSCRIPTIONS } from "@/lib/notify/endpoint";
import { vapidConfig } from "@/lib/notify/vapid";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { runNotify, type PushSender } from "@/lib/worker/notify";
import { webPushSender } from "@/lib/worker/push-sender";
import { runWorker } from "@/lib/worker/run";

const kst = (s: string) => new Date(`${s}+09:00`);

const FATHER = "u-father";
const DAUGHTER = "u-daughter";
const SON = "u-son";
const STRANGER = "u-stranger";

const med = (id: string, status: Medication["status"] = "active"): Medication => ({
  id,
  profile_id: "p-father",
  source_record_ids: [],
  source_kind: "document",
  drug_name_raw: "가상혈압약정",
  dose_per_time: 1,
  dose_unit: "정",
  times_per_day: 1,
  total_days: 30,
  instructions_raw: null,
  is_prn: false,
  course_start: "2026-12-14",
  expected_end_date: "2027-01-12",
  status,
});

function makeStore(): DemoStore {
  const pref = (user: string, kind: "dose" | "missed_dose") => ({
    id: `pref-${user}-${kind}`,
    profile_id: "p-father",
    recipient_user_id: user,
    kind,
    enabled: true,
    quiet_start: "22:00",
    quiet_end: "07:00",
  });
  const sub = (user: string) => ({
    id: `sub-${user}`,
    user_id: user,
    endpoint: `https://push.example.test/${user}`,
    p256dh: "k",
    auth: "a",
    user_agent_family: "chrome",
    created_at: "2026-12-15T00:00:00Z",
  });
  return {
    format: 1,
    generated_on: "2026-12-16",
    current_user_id: DAUGHTER,
    users: [
      { id: FATHER, display_name: "김영수" },
      { id: DAUGHTER, display_name: "김지은" },
      { id: SON, display_name: "김지훈" },
      { id: STRANGER, display_name: "무관" },
    ],
    profiles: [
      { id: "p-father", account_user_id: FATHER, display_name: "김영수", birth_date: "1948-03-02" },
      { id: "p-stranger", account_user_id: STRANGER, display_name: "무관", birth_date: "1980-01-01" },
    ],
    profile_access: [
      { profile_id: "p-father", user_id: DAUGHTER, can_view: true, can_edit: true, is_manager: false, relation_label: "딸" },
      { profile_id: "p-father", user_id: SON, can_view: true, can_edit: false, is_manager: false, relation_label: "아들" },
    ],
    documents: [],
    records: [],
    medications: [med("m1"), med("m2", "stopped_by_user")],
    medication_schedules: [],
    medication_doses: [
      { id: "d-lunch", medication_id: "m1", schedule_id: null, scheduled_at: "2026-12-16T12:30:00+09:00" },
      { id: "d-evening", medication_id: "m1", schedule_id: null, scheduled_at: "2026-12-16T20:30:00+09:00" },
      { id: "d-2100", medication_id: "m1", schedule_id: null, scheduled_at: "2026-12-16T21:00:00+09:00" },
      { id: "d-bed", medication_id: "m1", schedule_id: null, scheduled_at: "2026-12-16T22:00:00+09:00" },
      { id: "d-stopped", medication_id: "m2", schedule_id: null, scheduled_at: "2026-12-16T12:30:00+09:00" },
    ],
    medication_logs: [],
    symptoms: [],
    self_reports: [],
    notification_prefs: [pref(FATHER, "dose"), pref(DAUGHTER, "missed_dose"), pref(SON, "missed_dose")],
    push_subscriptions: [sub(FATHER), sub(DAUGHTER), sub(SON)],
    notification_deliveries: [],
  };
}

type Sent = { endpoint: string; payload: { title: string; body: string; url: string; tag: string } };

/** 가짜 발송기. failures[endpoint]에 상태 코드를 넣으면 그 횟수만큼 실패한다. */
function fakeSender(failures: Record<string, number[]> = {}) {
  const sent: Sent[] = [];
  let calls = 0;
  const send: PushSender = async (sub, payload) => {
    calls += 1;
    const queue = failures[sub.endpoint];
    const code = queue?.shift();
    if (code !== undefined) throw Object.assign(new Error("push failed"), { statusCode: code });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    return { statusCode: 201 };
  };
  return { send, sent, calls: () => calls };
}

function setup() {
  const store = makeStore();
  const backend = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects: createMemoryObjectStore() });
  const sender = fakeSender();
  const run = (at: string, s = sender) => runNotify(backend, s.send, { now: () => kst(at) });
  const to = (user: string) => sender.sent.filter((x) => x.endpoint.endsWith(user));
  return { store, backend, sender, run, to };
}

describe("M-09 규칙(순수 함수, KST)", () => {
  it("조용한 시간 22:00~07:00은 자정을 넘는다", () => {
    expect(isQuietTime("22:00", "22:00", "07:00")).toBe(true);
    expect(isQuietTime("23:59", "22:00", "07:00")).toBe(true);
    expect(isQuietTime("00:00", "22:00", "07:00")).toBe(true);
    expect(isQuietTime("06:59", "22:00", "07:00")).toBe(true);
    expect(isQuietTime("07:00", "22:00", "07:00")).toBe(false);
    expect(isQuietTime("21:59", "22:00", "07:00")).toBe(false);
    expect(isQuietTime("13:00", "13:00", "13:00")).toBe(false);
    expect(isQuietTime("13:30", "13:00", "14:00")).toBe(true);
  });

  it("조용한 시간에 걸리면 끝나는 시각으로 미룬다(자정 전·후, KST 날짜 경계)", () => {
    expect(deferPastQuiet(kst("2026-12-16T23:00:00"), "22:00", "07:00")).toEqual(kst("2026-12-17T07:00:00"));
    expect(deferPastQuiet(kst("2026-12-17T01:30:00"), "22:00", "07:00")).toEqual(kst("2026-12-17T07:00:00"));
    expect(deferPastQuiet(kst("2026-12-16T14:30:00"), "22:00", "07:00")).toEqual(kst("2026-12-16T14:30:00"));
    // UTC로는 전날인 KST 새벽(00:30 KST = 15:30Z 전날)도 KST 날짜로 판단한다
    expect(deferPastQuiet(new Date("2026-12-16T15:30:00Z"), "22:00", "07:00")).toEqual(kst("2026-12-17T07:00:00"));
  });

  it("때 이름: F-05-R1a 기본 시각 08:00·12:30·18:30·22:00 = 아침·점심·저녁·취침", () => {
    expect(["08:00", "12:30", "18:30", "22:00"].map((t) => slotOf(`2026-12-16T${t}:00+09:00`))).toEqual([
      "morning",
      "lunch",
      "evening",
      "bedtime",
    ]);
  });

  it("AC-F15-7 판정 전에 체크된 dose는 보낼 시각이 없다", () => {
    const c: NotifyCandidate = {
      dose_id: "d",
      profile_id: "p",
      profile_name: "김영수",
      scheduled_at: "2026-12-16T12:30:00+09:00",
      has_active_log: true,
      kind: "missed_dose",
      recipient_user_id: DAUGHTER,
      quiet_start: "22:00",
      quiet_end: "07:00",
    };
    expect(dueAt(c, kst("2026-12-16T14:30:00"))).toBeNull();
    expect(dueAt({ ...c, has_active_log: false }, kst("2026-12-16T14:29:59"))).toBeNull();
    expect(dueAt({ ...c, has_active_log: false }, kst("2026-12-16T14:30:00"))).toEqual(kst("2026-12-16T14:30:00"));
  });
});

describe("AC-F15-3 알림 템플릿 검사(EXP-1·EXP-4)", () => {
  const ids = Object.keys(ko.notify.templates) as TemplateId[];

  it("AC-F15-3 약 이름 자리표시자·EXP-1 금지 표현·명령형 어미가 0건", () => {
    const problems: string[] = [];
    for (const id of ids) {
      const { title, body } = ko.notify.templates[id];
      for (const text of [title, body]) {
        for (const p of text.matchAll(/\{(\w+)\}/g)) {
          if (!NOTIFICATION_PLACEHOLDERS.includes(p[1])) problems.push(`${id}: 자리표시자 {${p[1]}}`);
        }
        for (const phrase of BANNED_PHRASES) if (text.includes(phrase)) problems.push(`${id}: 금지 표현 ${phrase}`);
        if (NOTIFICATION_IMPERATIVE.test(text)) problems.push(`${id}: 명령형 어미`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("AC-F15-3 검사가 금지 표현·약 이름 자리표시자를 실제로 잡는다", () => {
    expect(NOTIFICATION_IMPERATIVE.test("약을 복용하세요")).toBe(true);
    expect(BANNED_PHRASES.some((p) => "지금 복용하세요".includes(p))).toBe(true);
    expect(NOTIFICATION_PLACEHOLDERS.includes("drug_name")).toBe(false);
  });

  it("F-15-R6 미복용 알림은 잠금 화면용이라 시각을 넣지 않고, 복약 알림은 시각을 넣는다", () => {
    expect(ko.notify.templates.missed_dose_v1.body).not.toContain("{time}");
    expect(renderTemplate("dose_v1", { name: "김영수", time: "08:00", slot: "아침" }).body).toBe("김영수님의 08:00 복약 시간이에요");
    expect(renderTemplate("missed_dose_v1", { name: "김영수", time: "12:30", slot: "점심" }).body).toBe(
      "김영수님의 점심 복약 체크가 아직 없어요",
    );
  });
});

describe("notify 작업(가짜 시계, 시연 저장소 + 가짜 발송기)", () => {
  it("AC-F15-1 12:30 dose를 14:30까지 체크하지 않으면 보호자에게 14:35 안에 1회", async () => {
    const env = setup();
    expect((await env.run("2026-12-16T14:29:00")).sent).toBe(0);
    await env.run("2026-12-16T14:30:00");
    await env.run("2026-12-16T14:35:00");
    const daughter = env.to(DAUGHTER);
    expect(daughter).toHaveLength(1);
    expect(daughter[0].payload.body).toBe("김영수님의 점심 복약 체크가 아직 없어요");
    const d = env.store.notification_deliveries!.find((x) => x.recipient_ref === DAUGHTER)!;
    expect(d).toMatchObject({ kind: "missed_dose", status: "sent", template_id: "missed_dose_v1", latency_ms: 0 });
    expect(Date.parse(d.sent_at!) - kst("2026-12-16T14:30:00").getTime()).toBeLessThanOrEqual(5 * 60_000);
    // 그만둔 약의 dose는 보내지 않는다
    expect(env.sender.sent.some((x) => x.payload.tag.includes("d-stopped"))).toBe(false);
  });

  it("AC-F15-2 워커가 3번 돌거나 체크 취소 뒤 다시 놓침이 되어도 발송 기록은 1건", async () => {
    const env = setup();
    for (const at of ["2026-12-16T14:30:00", "2026-12-16T14:31:00", "2026-12-16T14:32:00"]) await env.run(at);
    env.store.medication_logs.push({
      id: "log-1",
      profile_id: "p-father",
      medication_id: "m1",
      dose_id: "d-lunch",
      taken_at: "2026-12-16T14:40:00+09:00",
      checked_by: FATHER,
      canceled_at: "2026-12-16T14:45:00+09:00",
    });
    await env.run("2026-12-16T14:50:00");
    const rows = env.store.notification_deliveries!.filter((x) => x.dose_id === "d-lunch" && x.recipient_ref === DAUGHTER);
    expect(rows).toHaveLength(1);
    expect(env.to(DAUGHTER)).toHaveLength(1);
  });

  it("AC-F15-7 14:29에 체크된 dose는 14:30 판정에서 발송 0건", async () => {
    const env = setup();
    env.store.medication_logs.push({
      id: "log-1",
      profile_id: "p-father",
      medication_id: "m1",
      dose_id: "d-lunch",
      taken_at: "2026-12-16T14:29:00+09:00",
      checked_by: FATHER,
      canceled_at: null,
    });
    expect((await env.run("2026-12-16T14:30:00")).sent).toBe(0);
    expect(env.sender.calls()).toBe(0);
    expect(env.store.notification_deliveries).toEqual([]);
  });

  it("AC-F15-4 조용한 시간 22:00~07:00에 23:00 놓침이 생기면 07:00에 1회", async () => {
    const env = setup();
    env.store.medication_doses = env.store.medication_doses.filter((d) => d.id === "d-2100");
    expect((await env.run("2026-12-16T23:00:00")).sent).toBe(0);
    expect((await env.run("2026-12-17T06:59:00")).sent).toBe(0);
    await env.run("2026-12-17T07:00:00");
    await env.run("2026-12-17T07:01:00");
    expect(env.to(DAUGHTER)).toHaveLength(1);
    expect(env.to(SON)).toHaveLength(1);
    expect(env.store.notification_deliveries!.find((x) => x.recipient_ref === DAUGHTER)!.scheduled_for).toBe(
      kst("2026-12-17T07:00:00").toISOString(),
    );
  });

  it("AC-F15-8 취침 22:00 본인 복약 알림은 22:00에, 22:30 보호자 미복용은 07:00에 1회", async () => {
    const env = setup();
    env.store.medication_doses = env.store.medication_doses.filter((d) => d.id === "d-bed" || d.id === "d-evening");
    await env.run("2026-12-16T22:00:00");
    const father = env.to(FATHER);
    expect(father).toHaveLength(1);
    expect(father[0].payload.body).toBe("김영수님의 22:00 복약 시간이에요");
    const fatherRow = env.store.notification_deliveries!.find((x) => x.recipient_ref === FATHER)!;
    expect(Date.parse(fatherRow.sent_at!) - kst("2026-12-16T22:00:00").getTime()).toBeLessThanOrEqual(5 * 60_000);
    // 20:30 dose의 미복용 판정은 22:30(조용한 시간) → 07:00
    expect((await env.run("2026-12-16T22:30:00")).sent).toBe(0);
    await env.run("2026-12-17T07:00:00");
    const daughter = env.to(DAUGHTER);
    // 22:00 취침 dose의 미복용(00:00 판정)도 조용한 시간이라 같은 07:00에 1회씩
    expect(daughter.map((x) => x.payload.tag)).toEqual(["missed_dose-d-evening", "missed_dose-d-bed"]);
    expect(daughter[0].payload.body).toBe("김영수님의 저녁 복약 체크가 아직 없어요");
  });

  it("AC-F15-5 권한이 철회된 가족에게는 놓침이 생겨도 발송 0건", async () => {
    const env = setup();
    env.store.profile_access = env.store.profile_access.filter((a) => a.user_id !== SON);
    await env.run("2026-12-16T14:30:00");
    expect(env.to(SON)).toHaveLength(0);
    expect(env.to(DAUGHTER)).toHaveLength(1);
    // can_view만 꺼진 경우도 같다
    const env2 = setup();
    env2.store.profile_access.find((a) => a.user_id === SON)!.can_view = false;
    await env2.run("2026-12-16T14:30:00");
    expect(env2.to(SON)).toHaveLength(0);
  });

  it("AC-F15-6 410 응답 구독은 삭제되고 다음 발송 대상에서 빠진다", async () => {
    const env = setup();
    const gone = fakeSender({ [`https://push.example.test/${DAUGHTER}`]: [410] });
    const result = await env.run("2026-12-16T14:30:00", gone);
    expect(result.removedSubscriptions).toBe(1);
    expect(env.store.push_subscriptions!.some((s) => s.user_id === DAUGHTER)).toBe(false);
    expect(env.store.notification_deliveries!.find((x) => x.recipient_ref === DAUGHTER)!.status).toBe("gone");
    const before = gone.calls();
    await env.run("2026-12-16T22:30:00", gone);
    await env.run("2026-12-17T07:00:00", gone);
    expect(gone.sent.filter((x) => x.endpoint.endsWith(DAUGHTER))).toHaveLength(0);
    expect(gone.calls() - before).toBeGreaterThan(0); // 아들에게는 계속 보낸다
  });

  it("F-15-R7 기타 실패는 1회 재시도 후 결과 기록(성공하면 sent, 두 번 실패하면 failed·구독 유지)", async () => {
    const env = setup();
    const flaky = fakeSender({
      [`https://push.example.test/${DAUGHTER}`]: [500],
      [`https://push.example.test/${SON}`]: [500, 503],
    });
    await env.run("2026-12-16T14:30:00", flaky);
    const status = (user: string) => env.store.notification_deliveries!.find((x) => x.recipient_ref === user)!.status;
    expect(status(DAUGHTER)).toBe("sent");
    expect(status(SON)).toBe("failed");
    expect(env.store.push_subscriptions!.some((s) => s.user_id === SON)).toBe(true);
  });

  it("NFR-20 알림 본문·발송 기록에 약 이름이 없다", async () => {
    const env = setup();
    await env.run("2026-12-16T12:30:00");
    await env.run("2026-12-16T14:30:00");
    expect(env.sender.sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(env.sender.sent)).not.toContain("가상혈압약정");
    expect(JSON.stringify(env.store.notification_deliveries)).not.toContain("가상혈압약정");
  });

  it("복약 알림은 예정 시각 30분이 지나면 늦게 보내지 않는다", async () => {
    const env = setup();
    await env.run("2026-12-16T13:00:00");
    expect(env.to(FATHER)).toHaveLength(0);
  });

  it("F-15-R7 notify 작업: 발송기가 없으면 skipped, 있으면 notified로 끝난다", async () => {
    const env = setup();
    const job = () => ({
      id: `job-${Math.random()}`,
      kind: "notify" as const,
      document_id: null,
      page_no: null,
      status: "queued" as const,
      attempts: 0,
      run_after: "2026-12-16T00:00:00Z",
      locked_until: null,
      last_error_code: null,
      created_at: "2026-12-16T00:00:00Z",
    });
    env.store.jobs = [job()];
    expect((await runWorker(env.backend)).map((l) => l.outcome)).toEqual(["skipped"]);
    env.store.jobs.push(job());
    const logs = await runWorker(env.backend, { pushSender: env.sender.send, clock: () => kst("2026-12-16T14:30:00") });
    expect(logs.map((l) => l.outcome)).toEqual(["notified"]);
    expect(env.store.jobs.every((j) => j.status === "done")).toBe(true);
    expect(env.to(DAUGHTER)).toHaveLength(1);
  });

  it("payload 이동 주소는 오늘의 복약", () => {
    const p = buildPayload({
      dose_id: "d",
      profile_id: "p",
      profile_name: "김영수",
      scheduled_at: "2026-12-16T08:00:00+09:00",
      has_active_log: false,
      kind: "dose",
      recipient_user_id: FATHER,
      quiet_start: "22:00",
      quiet_end: "07:00",
    });
    expect(p).toEqual({ title: "건강내비", body: "김영수님의 08:00 복약 시간이에요", url: "/meds", tag: "dose-d" });
  });
});

describe("SCR-21 알림 설정 저장소(8.5 RLS와 같은 규칙)", () => {
  const repoAs = (store: DemoStore, user: string) =>
    createMemoryRepository(store, { actorUserId: user, now: () => kst("2026-12-16T10:00:00") });

  it("F-15-R2 저장 전에는 기본값(복약 꺼짐·미복용 켬), 본인 프로필은 미복용 없음", async () => {
    const store = makeStore();
    store.notification_prefs = [];
    const s = await repoAs(store, DAUGHTER).getNotificationSettings();
    expect(s.profiles.map((p) => [p.profile.profile.id, p.dose, p.missed_dose, p.quiet_start, p.quiet_end, p.saved])).toEqual([
      ["p-father", false, true, "22:00", "07:00", false],
    ]);
    const self = await repoAs(store, FATHER).getNotificationSettings();
    expect(self.profiles[0]).toMatchObject({ dose: false, missed_dose: false });
  });

  it("수신자 본인 설정만 저장하고, 볼 수 없는 프로필은 not_found, 잘못된 시각은 invalid", async () => {
    const store = makeStore();
    store.notification_prefs = [];
    const daughter = repoAs(store, DAUGHTER);
    await daughter.saveNotificationPrefs("p-father", { dose: true, missed_dose: false, quiet_start: "23:00", quiet_end: "06:00" });
    expect(store.notification_prefs!.map((p) => [p.recipient_user_id, p.kind, p.enabled, p.quiet_start])).toEqual([
      [DAUGHTER, "dose", true, "23:00"],
      [DAUGHTER, "missed_dose", false, "23:00"],
    ]);
    await expect(
      repoAs(store, STRANGER).saveNotificationPrefs("p-father", { dose: true, missed_dose: true, quiet_start: "22:00", quiet_end: "07:00" }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      daughter.saveNotificationPrefs("p-father", { dose: true, missed_dose: true, quiet_start: "25:00", quiet_end: "07:00" }),
    ).rejects.toBeInstanceOf(DataAccessError);
    // 다른 사람(아들)에게는 딸의 설정이 보이지 않는다
    expect((await repoAs(store, SON).getNotificationSettings()).profiles[0].saved).toBe(false);
  });

  it("구독: 허용 목록 주소만, 내 같은 endpoint는 지우고 다시 넣고, 삭제는 본인 것만", async () => {
    const store = makeStore();
    const daughter = repoAs(store, DAUGHTER);
    for (const endpoint of ["http://fcm.googleapis.com/fcm/send/1", "https://push.example.test/1", "https://127.0.0.1/1"]) {
      await expect(daughter.addPushSubscription({ endpoint, p256dh: "k", auth: "a", user_agent_family: null })).rejects.toMatchObject({
        code: "invalid",
      });
    }
    const mine = "https://fcm.googleapis.com/fcm/send/daughter-1";
    await daughter.addPushSubscription({ endpoint: mine, p256dh: "k1", auth: "a1", user_agent_family: "chrome" });
    await daughter.addPushSubscription({ endpoint: mine, p256dh: "k2", auth: "a2", user_agent_family: "chrome" });
    expect(store.push_subscriptions!.filter((s) => s.endpoint === mine).map((s) => [s.user_id, s.p256dh])).toEqual([[DAUGHTER, "k2"]]);
    await daughter.removePushSubscription(`https://push.example.test/${SON}`);
    expect(store.push_subscriptions!.some((s) => s.endpoint.endsWith(SON))).toBe(true);
    await daughter.removePushSubscription(`https://push.example.test/${DAUGHTER}`);
    expect((await daughter.getNotificationSettings()).subscription_count).toBe(1);
  });

  it("보안 검토: 다른 사용자의 같은 endpoint는 지우지 않고 invalid", async () => {
    const store = makeStore();
    const shared = "https://updates.push.services.mozilla.com/wpush/v2/shared";
    await repoAs(store, DAUGHTER).addPushSubscription({ endpoint: shared, p256dh: "k", auth: "a", user_agent_family: "firefox" });
    await expect(
      repoAs(store, SON).addPushSubscription({ endpoint: shared, p256dh: "k2", auth: "a2", user_agent_family: "firefox" }),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(store.push_subscriptions!.filter((s) => s.endpoint === shared).map((s) => s.user_id)).toEqual([DAUGHTER]);
  });

  it("보안 검토: 사용자마다 구독 5개까지(내 것을 다시 넣는 것은 개수에 더하지 않음)", async () => {
    const store = makeStore();
    store.push_subscriptions = [];
    const daughter = repoAs(store, DAUGHTER);
    const ep = (i: number) => `https://web.push.apple.com/device-${i}`;
    for (let i = 1; i <= MAX_PUSH_SUBSCRIPTIONS; i += 1) {
      await daughter.addPushSubscription({ endpoint: ep(i), p256dh: "k", auth: "a", user_agent_family: "safari" });
    }
    await daughter.addPushSubscription({ endpoint: ep(1), p256dh: "k9", auth: "a9", user_agent_family: "safari" });
    await expect(daughter.addPushSubscription({ endpoint: ep(6), p256dh: "k", auth: "a", user_agent_family: "safari" })).rejects.toMatchObject({
      code: "invalid",
    });
    await repoAs(store, SON).addPushSubscription({ endpoint: ep(7), p256dh: "k", auth: "a", user_agent_family: "safari" });
    expect(store.push_subscriptions!.filter((s) => s.user_id === DAUGHTER)).toHaveLength(MAX_PUSH_SUBSCRIPTIONS);
  });
});

describe("보안 검토 S4-5: 푸시 주소 허용 목록·발송 묶음·마감", () => {
  it("허용 목록: 브라우저 푸시 서비스 주소만, 2048자 이하", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://api.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      `https://fcm.googleapis.com/${"a".repeat(2021)}`,
    ]) {
      expect(isAllowedPushEndpoint(ok)).toBe(true);
    }
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com",
      "https://fcm.googleapis.com.evil.test/x",
      "https://fcm.googleapis.com@evil.test/x",
      "https://fcm.googleapis.com:8443/x",
      "https://notify.windows.com/x",
      "https://169.254.169.254/latest",
      "https://localhost/x",
      `https://fcm.googleapis.com/${"a".repeat(2022)}`,
    ]) {
      expect(isAllowedPushEndpoint(bad)).toBe(false);
    }
  });

  it("발송기는 허용 목록 밖 주소로 보내지 않고 410처럼 다뤄 워커가 구독을 지운다", async () => {
    const env = setup();
    const sender = webPushSender({ publicKey: "pub", privateKey: "pri", subject: "mailto:a@b.test" });
    await expect(sender({ endpoint: "https://127.0.0.1/x", p256dh: "k", auth: "a" }, "{}")).rejects.toMatchObject({ statusCode: 410 });
    // 시연 구독 주소(push.example.test)는 모두 허용 목록 밖: 네트워크 요청 없이 gone으로 끝나고 지워진다
    const r = await runNotify(env.backend, sender, { now: () => kst("2026-12-16T14:30:00") });
    expect(r).toMatchObject({ sent: 0, failed: 0, gone: 2, removedSubscriptions: 2 });
    expect(env.store.push_subscriptions!.map((s) => s.user_id)).toEqual([FATHER]);
  });

  it("한 수신자의 구독은 한꺼번에 보내고, 느린 주소는 마감에서 끊고 남은 후보는 다음으로 넘긴다", async () => {
    const env = setup();
    const slow = `https://push.example.test/${DAUGHTER}-slow`;
    env.store.push_subscriptions!.push({ ...env.store.push_subscriptions![1], id: "sub-slow", endpoint: slow });
    const started: string[] = [];
    const send: PushSender = (sub) => {
      started.push(sub.endpoint);
      return sub.endpoint === slow ? new Promise(() => undefined) : Promise.resolve({ statusCode: 201 });
    };
    const t0 = Date.now();
    const r = await runNotify(env.backend, send, { now: () => kst("2026-12-16T14:30:00"), deadlineMs: 50 });
    expect(Date.now() - t0).toBeLessThan(2_000);
    // 딸의 두 구독은 느린 주소를 기다리지 않고 함께 시작했고, 딸에게는 하나라도 갔으니 sent
    expect(started.filter((e) => e.includes(DAUGHTER))).toHaveLength(2);
    expect(r.sent).toBe(1);
    // 마감 뒤에는 새 후보(아들)를 선점하지 않는다 → 다음 분에 다시 후보
    expect(env.store.notification_deliveries!.filter((x) => x.recipient_ref === SON)).toHaveLength(0);
    const next = await runNotify(env.backend, async () => ({ statusCode: 201 }), { now: () => kst("2026-12-16T14:31:00") });
    expect(next.sent).toBe(1);
  });
});

describe("VAPID 설정(서버 환경 변수, ACC-4)", () => {
  it("키 2개가 없으면 null, subject는 https 주소나 mailto만", () => {
    expect(vapidConfig({})).toBeNull();
    expect(vapidConfig({ VAPID_PUBLIC_KEY: "pub" })).toBeNull();
    expect(vapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "pri" }, "https://app.example.test")?.subject).toBe(
      "https://app.example.test",
    );
    expect(vapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "pri" }, "http://localhost:3000")?.subject).toBe(
      "mailto:notify@example.com",
    );
    expect(vapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "pri", VAPID_SUBJECT: "mailto:a@b.test" })?.subject).toBe(
      "mailto:a@b.test",
    );
  });
});
