import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { cancelDoseAction, checkDoseAction, setMedicationScheduleAction } from "@/app/meds/actions";
import { readMedicationDay } from "@/lib/data/medication";

const state = vi.hoisted(() => ({
  signedIn: true, duplicate: false, canceled: true,
  requests: [] as { url: URL; method: string; body: unknown }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({
    supabase: client, claims: state.signedIn ? { sub: "self" } : null,
  }),
}));

const id = "10000000-0000-0000-0000-000000000001";
const medId = "20000000-0000-0000-0000-000000000001";
const medication = { id: medId, drug_name_raw: "가상정", status: "active", course_start: "2026-12-16", is_prn: false };
const client = createClient("http://127.0.0.1:54321", "fake-key", {
  auth: { persistSession: false },
  global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    state.requests.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (url.pathname.endsWith("/medications")) return Response.json([{ ...medication, medication_schedules: [{ id: "schedule" }] }]);
    if (url.pathname.endsWith("/medication_doses")) {
      return Response.json([{
        id, medication_id: medId, schedule_id: "schedule", scheduled_at: "2026-12-16T08:00:00+09:00",
        medication_logs: [{ checked_by: "self", taken_at: "2026-12-16T08:05:00+09:00" }],
      }]);
    }
    if (method === "PATCH") {
      return Response.json(state.canceled ? { id } : null, { status: state.canceled ? 200 : 406 });
    }
    if (url.pathname.endsWith("/medication_logs") && state.duplicate) {
      return Response.json({ code: "23505" }, { status: 409 });
    }
    return Response.json(null);
  } },
});
const form = (field: string, value: string) => {
  const data = new FormData();
  data.set(field, value);
  return data;
};

beforeEach(() => {
  state.signedIn = true; state.duplicate = false; state.canceled = true; state.requests = [];
});

it("실제 복약 화면은 선택 프로필의 KST 날짜와 취소 안 된 기록으로 오늘 일정을 구성한다", async () => {
  const day = await readMedicationDay(client, "own", "2026-12-16", [{
    is_self: true, can_edit: true, relation_label: null,
    profile: { id: "own", account_user_id: "self", display_name: "가상본인", birth_date: "1980-01-01" },
  }]);
  expect(day.doses[0]).toMatchObject({ medication: { id: medId }, log: { checked_by_name: "가상본인" } });
  const query = state.requests.find(x => x.url.pathname.endsWith("/medication_doses"))!.url.searchParams;
  expect(query.get("medications.profile_id")).toBe("eq.own");
  expect(query.get("medication_logs.canceled_at")).toBe("is.null");
  expect(query.getAll("scheduled_at")).toEqual(["gte.2026-12-16T00:00:00+09:00", "lt.2026-12-17T00:00:00+09:00"]);
});

it("체크는 DB에서 약 ID를 조회하고 중복을 안내하며 취소는 본인 기록으로 제한한다", async () => {
  state.duplicate = true;
  const check = form("doseId", id);
  check.set("medicationId", "forged");
  await expect(checkDoseAction(check)).rejects.toMatchObject({ digest: expect.stringContaining("notice=already_checked") });
  expect(state.requests.at(-1)?.body).toEqual({ medication_id: medId, dose_id: id });
  await expect(cancelDoseAction(form("logId", id))).rejects.toMatchObject({ digest: expect.stringContaining("notice=canceled") });
  const update = state.requests.at(-1)!;
  expect(update.url.searchParams.get("checked_by")).toBe("eq.self");
  expect(update.url.searchParams.get("canceled_at")).toBe("is.null");

  state.signedIn = false;
  const before = state.requests.length;
  await expect(checkDoseAction(check)).rejects.toMatchObject({ digest: expect.stringContaining(";/start;") });
  expect(state.requests).toHaveLength(before);
});

it("일정 확인은 서류 확정 때 저장한 PRN 값으로 기존 일정 저장 RPC를 호출한다", async () => {
  const data = form("medicationId", medId);
  data.set("time", "08:00");
  data.set("isPrn", "true");
  await expect(setMedicationScheduleAction(data)).rejects.toMatchObject({ digest: expect.stringContaining("notice=schedule_set") });
  const rpc = state.requests.at(-1)!;
  expect(rpc.url.pathname).toMatch(/set_medication_schedule$/);
  expect(rpc.body).toEqual({ p_medication_id: medId, p_times: ["08:00"], p_is_prn: false });
});
