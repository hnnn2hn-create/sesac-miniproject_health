// [MVP 전용 — 0b B-0에서 삭제] UI-1: 시드 검증과 저장소 상태 만들기.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStore, resolveDate, type SeedInput } from "@/lib/demo/seed";

const TODAY = "2026-12-11";
const demo = (): SeedInput => JSON.parse(readFileSync("seed/demo.json", "utf8"));

function errorsOf(mutate: (s: SeedInput) => void): string[] {
  const seed = demo();
  mutate(seed);
  const r = buildStore(seed, TODAY);
  if (r.ok) throw new Error("거부되어야 하는 seed가 통과했다");
  return r.errors;
}

describe("UI-1 시드 파일 검증", () => {
  it("저장소의 seed/demo.json은 통과하고 현재 사용자는 김지은이다", () => {
    const r = buildStore(demo(), TODAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const me = r.store.users.find((u) => u.id === r.store.current_user_id);
    expect(me?.display_name).toBe("김지은");
    expect(r.store.profiles.map((p) => p.display_name)).toEqual(["김영수", "김지은", "김지훈", "박수진"]);
    // 김영수 프로필에 딸·아들이 보기+편집 권한
    const grants = r.store.profile_access.filter((a) => a.profile_id === "p-youngsoo" && !a.is_manager);
    expect(grants.map((g) => [g.relation_label, g.can_edit])).toEqual([
      ["딸", true],
      ["아들", true],
    ]);
  });

  it("상대 날짜(today, today-3, today+2)를 seed 실행일 기준으로 바꾼다", () => {
    expect(resolveDate("today", TODAY)).toBe("2026-12-11");
    expect(resolveDate("today-3", TODAY)).toBe("2026-12-08");
    expect(resolveDate("today+2", TODAY)).toBe("2026-12-13");
    expect(resolveDate("2026-01-05", TODAY)).toBe("2026-01-05");
  });

  it("체크 기록은 예정 시각에 연결되고 체크한 사람이 남는다", () => {
    const r = buildStore(demo(), TODAY);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const todayAmlo = r.store.medication_logs.find((l) => l.dose_id === "dose-amlodipine-2026-12-11-0800");
    expect(todayAmlo?.checked_by).toBe("u-jihun");
  });

  it("없는 사람을 가리키면 경로와 이유를 함께 거부한다", () => {
    const errors = errorsOf((s) => {
      s.family[0].member = "nobody";
    });
    expect(errors).toContain('family[0].member: people에 없는 사람 "nobody"');
  });

  it("권한 프리셋이 view·view_edit가 아니면 거부한다", () => {
    const errors = errorsOf((s) => {
      (s.family[0] as { preset: string }).preset = "admin";
    });
    expect(errors.some((e) => e.startsWith("family[0].preset:") && e.includes("view_edit"))).toBe(true);
  });

  it("복용 시각 개수가 1일 횟수와 다르면 거부한다", () => {
    const errors = errorsOf((s) => {
      s.medications[1].times = ["08:00"];
    });
    expect(errors).toContain("medications[1].times: 시각 1개가 1일 횟수 2와 다름");
  });

  it("보기 권한만 있는 사람의 체크 기록은 거부한다", () => {
    const errors = errorsOf((s) => {
      s.family[1].preset = "view";
    });
    expect(errors.some((e) => e.includes('"jihun"는 "youngsoo" 프로필의 편집 권한이 없음'))).toBe(true);
  });

  it("미래 날짜, 중복 키, 잘못된 날짜 형식, JSON에 없는 항목을 거부한다", () => {
    expect(errorsOf((s) => (s.documents[0].issued_on = "today+1"))).toContain("documents[0].issued_on: 미래 날짜");
    expect(errorsOf((s) => (s.people[1].key = "youngsoo")).some((e) => e.includes('키 "youngsoo"가 중복됨'))).toBe(true);
    expect(errorsOf((s) => (s.symptoms[0].started_on = "어제")).some((e) => e.startsWith("symptoms[0].started_on:"))).toBe(true);
    expect(errorsOf((s) => Object.assign(s, { extra: 1 })).some((e) => e.includes("extra"))).toBe(true);
  });

  it("자가 보고: 분류가 틀리거나 편집 권한 없는 사람이 적으면 거부한다(UI-2)", () => {
    expect(
      errorsOf((s) => ((s.self_reports[0] as { category: string }).category = "food")).some((e) =>
        e.startsWith("self_reports[0].category:"),
      ),
    ).toBe(true);
    expect(errorsOf((s) => (s.self_reports[0].reported_by = "jihun") && (s.family[1].preset = "view"))).toContain(
      'self_reports[0].reported_by: "jihun"는 "youngsoo" 프로필의 편집 권한이 없음',
    );
  });

  it("현재 사용자가 people에 없으면 거부한다", () => {
    expect(errorsOf((s) => (s.current_user = "ghost"))).toContain('current_user: people에 없는 사람 "ghost"');
  });
});
