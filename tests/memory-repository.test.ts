// [MVP 전용 — 0b B-0에서 삭제] UI-1: 메모리 저장소의 권한 검사(PRD 8.5 RLS와 같은 규칙, F-07-R2).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";

const TODAY = "2026-12-11";
const NOW = () => new Date("2026-12-11T03:00:00Z"); // KST 12:00

function storeWith(mutate: (s: SeedInput) => void = () => {}): DemoStore {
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

describe("UI-1 메모리 저장소 권한", () => {
  it("보기 전용 사용자는 체크·증상 메모를 쓸 수 없다(forbidden), 읽기는 된다", async () => {
    const store = storeWith((s) => {
      s.family[0].preset = "view"; // 김지은 → 아버지 프로필 보기만
      s.dose_checks = s.dose_checks.filter((c) => c.checked_by !== "jieun");
      s.self_reports = s.self_reports.filter((r) => r.reported_by !== "jieun");
    });
    const repo = createMemoryRepository(store, { now: NOW });
    const profile = await repo.getProfile("p-youngsoo");
    expect(profile.can_edit).toBe(false);
    const doses = await repo.listDosesOn("p-youngsoo", TODAY);
    const unchecked = doses.find((d) => d.log === null)!;
    await expectCode(repo.checkDose(unchecked.dose.id), "forbidden");
    await expectCode(
      repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 2, started_on: TODAY, note: "", include_in_card: false }),
      "forbidden",
    );
    const checked = doses.find((d) => d.log !== null)!;
    await expectCode(repo.cancelDoseLog(checked.log!.id), "forbidden");
    expect(store.medication_logs.every((l) => l.canceled_at === null)).toBe(true);
  });

  it("권한 없는 프로필은 보이지 않는다(not_found)", async () => {
    const store = storeWith((s) => {
      s.current_user = "jihun";
    });
    const repo = createMemoryRepository(store, { now: NOW });
    const names = (await repo.listProfiles()).map((p) => p.profile.display_name);
    expect(names).toEqual(["김지훈", "김영수"]); // 본인 먼저, 김지은 프로필은 권한 없음
    await expectCode(repo.listRecords("p-jieun"), "not_found");
    await expectCode(repo.listDosesOn("p-jieun", TODAY), "not_found");
  });

  it("보기+편집 가족은 체크할 수 있고, 같은 예정 시각을 다시 체크하면 already_checked", async () => {
    const changes: number[] = [];
    const store = storeWith();
    const repo = createMemoryRepository(store, { now: NOW, onChange: () => changes.push(1) });
    const doses = await repo.listDosesOn("p-youngsoo", TODAY);
    const pending = doses.find((d) => d.log === null)!;
    const log = await repo.checkDose(pending.dose.id);
    expect(log.checked_by).toBe("u-jieun");
    await expect(repo.checkDose(pending.dose.id)).rejects.toMatchObject({ code: "already_checked", message: "이미 체크됨(김지은)" });
    await repo.cancelDoseLog(log.id);
    await expect(repo.checkDose(pending.dose.id)).resolves.toMatchObject({ checked_by: "u-jieun" });
    expect(changes).toHaveLength(3);
  });

  it("오늘의 복약은 시각 순이고 체크한 사람 이름을 붙인다", async () => {
    const repo = createMemoryRepository(storeWith(), { now: NOW });
    const doses = await repo.listDosesOn("p-youngsoo", TODAY);
    const times = doses.map((d) => d.dose.scheduled_at.slice(11, 16));
    expect(times).toEqual([...times].sort());
    const amlo = doses.find((d) => d.medication.id === "med-amlodipine");
    expect(amlo?.log?.checked_by_name).toBe("김지훈");
  });
});
