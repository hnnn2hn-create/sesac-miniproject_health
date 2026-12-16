// S3-1 요약 카드 결정적 집계(F-04-R1·R1a·R2·R3·R13·R15)와 증상 메모·자가 보고(F-02-R1~R4).
// DB 쪽 집계(private.card_blocks)와 같은 결과인지는 tests/db/card-parity.test.ts가 본다.
import { violations } from "@/lib/copy/banned-phrases";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SelfReportsScreen, SymptomsScreen } from "@/components/demo/screens/notes";
import { SummaryCardScreen } from "@/components/demo/screens/records";
import { buildCard, CARD_SCHEMA_VERSION, type CardInput, cardHash, canonicalJson } from "@/lib/card/aggregate";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { AccessibleProfile, HealthRecord, Medication } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";

const TODAY = "2026-12-11";
const AS_OF = new Date("2026-12-11T03:00:00Z"); // KST 12:00
const A_FIXED = "앱에 등록된 약만 표시됩니다. 처방전 없이 드시는 약은 따로 확인하세요";
const DISCLAIMER = "이 카드는 사용자가 확인한 서류 내용과 자가 보고를 정리한 것으로, 의학적 판단을 제공하지 않습니다";
const noop = async () => {};
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const count = (s: string, sub: string) => s.split(sub).length - 1;

function demo(mutate: (s: SeedInput) => void = () => {}) {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  mutate(seed);
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return { store: r.store, repo: createMemoryRepository(r.store, { now: () => AS_OF }) };
}

const P = "p1";
const doc = (i: number) => `doc-${i}`;
function rec(id: string, occurred_on: string, extra: Partial<HealthRecord> = {}): HealthRecord {
  return {
    id,
    profile_id: P,
    record_type: "prescription",
    occurred_on,
    institution_name: "가상의원",
    title: "처방",
    department_code: "IM",
    department_raw: "내과",
    department_source: "document",
    user_confirmed: true,
    source_document_id: doc(1),
    ...extra,
  };
}
function med(id: string, extra: Partial<Medication> = {}): Medication {
  return {
    id,
    profile_id: P,
    source_record_ids: ["r1"],
    source_kind: "document",
    drug_name_raw: `가상정 ${id}`,
    dose_per_time: 1,
    dose_unit: "정",
    times_per_day: 2,
    total_days: 90,
    instructions_raw: "식후",
    is_prn: false,
    course_start: "2026-11-01",
    expected_end_date: "2027-01-29",
    status: "active",
    status_confirmed_at: "2026-11-01T09:00:00+09:00",
    ...extra,
  };
}
const base = (): CardInput => ({ records: [rec("r1", "2026-11-01")], medications: [], selfReports: [], symptoms: [] });

const selected = (can_edit: boolean): AccessibleProfile => ({
  profile: { id: P, account_user_id: null, display_name: "가상", birth_date: "1950-01-01" },
  is_self: false,
  can_edit,
  relation_label: "딸",
});

afterEach(() => vi.useRealTimers());

describe("S3-1 카드 집계(F-04)", () => {
  it("AC-F04-1 미확인 기록은 카드 어느 블록에도 없고, 미확인 기록만 근거인 약은 서류 라벨이 비어 있다", () => {
    const input = base();
    input.records.push(rec("r-unconf", "2026-12-01", { user_confirmed: false }), rec("r-dx", "2026-12-02", { record_type: "diagnosis", user_confirmed: false }));
    const card = buildCard(input, AS_OF);
    const json = JSON.stringify(card);
    expect(json).not.toContain("r-unconf");
    expect(json).not.toContain("r-dx");
    expect(card.blocks.b.items.map((r) => r.record_id)).toEqual(["r1"]);
    expect(card.blocks.c.items).toEqual([]);
  });

  it("AC-F04-2 같은 데이터·같은 as_of면 입력 순서·실행 날짜가 달라도 generated_at을 뺀 해시가 같다", () => {
    const input = base();
    input.records.push(rec("r2", "2026-11-01"), rec("r3", "2026-12-01", { record_type: "surgery" }));
    input.medications.push(med("m1"), med("m2", { course_start: "2026-11-01" }), med("m3", { status: "unknown" }));
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T00:00:00Z"));
    const first = { ...buildCard(input, AS_OF), generated_at: "2026-12-11T09:00:00+09:00" };
    vi.setSystemTime(new Date("2027-03-01T00:00:00Z"));
    const shuffled: CardInput = {
      records: [...input.records].reverse(),
      medications: [...input.medications].reverse(),
      selfReports: [],
      symptoms: [],
    };
    const second = { ...buildCard(shuffled, AS_OF), generated_at: "2027-03-01T09:00:00+09:00" };
    expect(cardHash(first)).toBe(cardHash(second));
    expect(cardHash(first)).toMatch(/^[0-9a-f]{64}$/);
    // 데이터가 바뀌면 해시도 바뀐다
    expect(cardHash(buildCard(base(), AS_OF))).not.toBe(cardHash(first));
    // 정규화: 키 순서와 무관
    expect(canonicalJson({ b: 1, a: [1, { d: null, c: "x" }] })).toBe('{"a":[1,{"c":"x","d":null}],"b":1}');
    expect(first.card_schema_version).toBe(CARD_SCHEMA_VERSION);
    expect(first.as_of).toBe("2026-12-11T12:00:00+09:00");
    expect(first.focus_department).toBeNull();
  });

  it("F-04-R1 복용 중 판정: status·종료 예정일·경과 30일 경계(as_of 기준)", () => {
    const input = base();
    input.medications.push(
      med("m-active"),
      med("m-unknown", { status: "unknown" }),
      med("m-ended-recent", { status: "ended", expected_end_date: "2026-11-20" }),
      med("m-ended-old", { status: "ended", expected_end_date: "2026-10-01" }),
      med("m-past-end", { expected_end_date: "2026-12-10" }),
      med("m-stopped", { status: "stopped_by_user", status_confirmed_at: "2026-12-05T10:00:00+09:00" }),
      med("m-self-off", { source_kind: "self_report", source_record_ids: [], include_in_card: false }),
    );
    // 확인일 11-01 → 11-30은 경과 29일(A), 12-01은 경과 30일(재확인 대기)
    const day29 = buildCard(input, new Date("2026-11-30T03:00:00Z"));
    expect(day29.blocks.a.items.map((m) => m.medication_id)).toContain("m-active");
    const day30 = buildCard(input, new Date("2026-12-01T03:00:00Z"));
    expect(day30.blocks.a.items.map((m) => m.medication_id)).not.toContain("m-active");
    expect(day30.blocks.a_review.items.find((m) => m.medication_id === "m-active")?.reason).toBe("reconfirm");

    const card = buildCard(input, AS_OF);
    const review = Object.fromEntries(card.blocks.a_review.items.map((m) => [m.medication_id, m.reason]));
    expect(review).toEqual({ "m-active": "reconfirm", "m-unknown": "unknown", "m-ended-recent": "ended", "m-past-end": "ended", "m-stopped": "ended" });
    expect(card.blocks.a.items).toEqual([]);
    expect(JSON.stringify(card)).not.toContain("m-ended-old");
    expect(JSON.stringify(card)).not.toContain("m-self-off");
    // 재확인 직후(확인일 갱신)면 다시 A블록
    input.medications[0].status_confirmed_at = "2026-12-01T09:00:00+09:00";
    expect(buildCard(input, AS_OF).blocks.a.items.map((m) => m.medication_id)).toEqual(["m-active"]);
  });

  it("F-04-R3 서류 근거 라벨은 확정된 가장 최근 출처 기록(발행일·기관), 직접 등록 약은 환자 자가 보고(입력일)", () => {
    const input = base();
    input.records.push(rec("r2", "2026-12-01", { institution_name: "가상서울병원" }), rec("r3", "2026-12-05", { user_confirmed: false }));
    input.medications.push(
      med("m1", { source_record_ids: ["r1", "r2", "r3"], status_confirmed_at: "2026-12-01T09:00:00+09:00" }),
      med("m-self", { source_kind: "self_report", source_record_ids: [], include_in_card: true, status_confirmed_at: "2026-12-03T09:00:00+09:00" }),
    );
    const [self, doc1] = buildCard(input, AS_OF).blocks.a.items;
    expect(doc1).toMatchObject({ source_kind: "document", source_date: "2026-12-01", source_institution: "가상서울병원", source_record_id: "r2" });
    expect(self).toMatchObject({ source_kind: "self_report", source_date: "2026-12-03", source_record_id: null });
  });

  it("AC-F02-1 카드 포함 토글이 꺼진 증상 메모·자가 보고는 카드에 없다(시연 데이터)", async () => {
    const { repo } = demo();
    const card = await repo.getCard("p-youngsoo", AS_OF);
    expect(card.blocks.e.items.map((s) => s.body_part)).toEqual(["머리"]);
    expect(JSON.stringify(card)).not.toContain("무릎"); // include_in_card = false
    const sym = await repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 2, started_on: TODAY, note: "가상 메모", include_in_card: false });
    expect(JSON.stringify(await repo.getCard("p-youngsoo", AS_OF))).not.toContain("가상 메모");
    await repo.setSymptomInCard(sym.id, true);
    expect(JSON.stringify(await repo.getCard("p-youngsoo", AS_OF))).toContain("가상 메모");
    const sr = await repo.addSelfReport("p-youngsoo", { category: "other", content: "가상 자가 보고", include_in_card: false });
    expect(JSON.stringify(await repo.getCard("p-youngsoo", AS_OF))).not.toContain("가상 자가 보고");
    await repo.setSelfReportInCard(sr.id, true);
    expect((await repo.getCard("p-youngsoo", AS_OF)).blocks.d.items[0]).toMatchObject({ content: "가상 자가 보고", reported_on: TODAY });
  });

  it("AC-F04-17 복용약 25개·진료 기록 30건: A블록 25개 모두, B블록 10건과 \"외 20건\"(화면)", () => {
    const input: CardInput = { records: [], medications: [], selfReports: [], symptoms: [] };
    for (let i = 0; i < 30; i += 1) input.records.push(rec(`r${String(i).padStart(2, "0")}`, `2026-11-${String(i + 1).padStart(2, "0")}`));
    for (let i = 0; i < 25; i += 1) input.medications.push(med(`m${String(i).padStart(2, "0")}`, { source_record_ids: [`r${String(i).padStart(2, "0")}`], status_confirmed_at: "2026-12-01T09:00:00+09:00" }));
    const card = buildCard(input, AS_OF);
    expect(card.blocks.a.items).toHaveLength(25);
    expect(card.blocks.b.items).toHaveLength(10);
    expect(card.blocks.b.more).toBe(20);
    expect(card.blocks.b.items[0].occurred_on).toBe("2026-11-30");
    const out = html(<SummaryCardScreen selected={selected(true)} today={TODAY} card={card} />);
    expect(count(out, 'data-testid="card-med"')).toBe(25);
    expect(count(out, 'data-testid="card-record"')).toBe(10);
    expect(out).toContain("외 20건(앱에서 보기)");
  });

  it("F-04-R15 블록 상한: C 10건, D 10건, E 5건, 넘은 수는 외 N건", () => {
    const input: CardInput = { records: [], medications: [], selfReports: [], symptoms: [] };
    for (let i = 0; i < 12; i += 1) input.records.push(rec(`dx${i}`, `2026-10-${String(i + 1).padStart(2, "0")}`, { record_type: "diagnosis" }));
    for (let i = 0; i < 11; i += 1) {
      input.selfReports.push({ id: `sr${i}`, profile_id: P, category: "allergy", content: `가상 ${i}`, reported_by: "u", reported_at: `2026-10-${String(i + 1).padStart(2, "0")}T09:00:00+09:00`, include_in_card: true });
    }
    for (let i = 0; i < 7; i += 1) {
      input.symptoms.push({ id: `s${i}`, profile_id: P, body_part: "머리", severity: i, started_on: `2026-12-0${i + 1}`, note: "", include_in_card: true });
    }
    const { c, d, e } = buildCard(input, AS_OF).blocks;
    expect([c.items.length, c.more, d.items.length, d.more, e.items.length, e.more]).toEqual([10, 2, 10, 1, 5, 2]);
    expect(e.items[0].started_on).toBe("2026-12-07");
  });
});

describe("S3-1 카드 화면(SCR-08)", () => {
  it("AC-F04-9 A블록 고정 문구와 하단 면책 문구가 원문 그대로 각 1회, 직접 등록 약에는 모두 \"환자 자가 보고\" 라벨", () => {
    const input = base();
    input.medications.push(
      med("m1", { status_confirmed_at: "2026-12-01T09:00:00+09:00" }),
      med("m-self", { source_kind: "self_report", source_record_ids: [], include_in_card: true, status_confirmed_at: "2026-12-03T09:00:00+09:00" }),
    );
    const out = html(<SummaryCardScreen selected={selected(true)} today={TODAY} card={buildCard(input, AS_OF)} />);
    expect(violations("card", out.replace(/<[^>]*>/g, ""))).toEqual([]);
    expect(count(out, A_FIXED)).toBe(1);
    expect(count(out, DISCLAIMER)).toBe(1);
    expect(out).toContain("[환자 자가 보고(2026-12-03)]");
    expect(out).toContain("[서류 근거(2026-11-01·가상의원)]");
    expect(out).toContain("카드 기준 시각 2026-12-11 12:00");
  });

  it("AC-F04-8(화면) 보기 전용이면 공유 링크 만들기 버튼이 비활성, 편집 권한이면 공유 화면으로 간다", () => {
    const card = buildCard(base(), AS_OF);
    const ro = html(<SummaryCardScreen selected={selected(false)} today={TODAY} card={card} />);
    expect(ro).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${ko.demo.card.share}</button>`));
    const rw = html(<SummaryCardScreen selected={selected(true)} today={TODAY} card={card} />);
    expect(rw).toContain('href="/card/share"');
  });

  it("시연 카드: 최근 종료 약은 확인 필요 영역, 미확인 처방 기록은 없음", async () => {
    const { repo } = demo();
    const card = await repo.getCard("p-youngsoo", AS_OF);
    expect(card.blocks.a.items.map((m) => m.drug_name)).toHaveLength(3);
    expect(card.blocks.a_review.items.map((m) => [m.drug_name, m.reason])).toEqual([["세레콕시브캡슐 200mg", "ended"]]);
    expect(card.blocks.b.items.map((r) => r.record_id)).not.toContain("rec-rx-unconfirmed");
  });

  it("AC-F04-7 시연 데이터로 카드 집계+서버 렌더링 30회: 중앙값 ≤ 1.5초, 최댓값 ≤ 3초", async () => {
    const { repo } = demo();
    const profile = (await repo.listProfiles()).find((p) => p.profile.id === "p-youngsoo")!;
    const times: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const t0 = performance.now();
      const card = await repo.getCard("p-youngsoo", new Date());
      html(<SummaryCardScreen selected={profile} today={TODAY} card={card} />);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = (times[14] + times[15]) / 2;
    console.info(`AC-F04-7 card render ms: median=${median.toFixed(2)} max=${times[29].toFixed(2)}`);
    expect(median).toBeLessThanOrEqual(1500);
    expect(times[29]).toBeLessThanOrEqual(3000);
  });
});

describe("S3-1 증상 메모·자가 보고(F-02)", () => {
  it("AC-F02-2 보기 전용 사용자의 메모·자가 보고 저장과 카드 포함 변경은 거부되고 저장 건수는 0", async () => {
    const { repo, store } = demo((s) => {
      s.family[0].preset = "view";
      s.dose_checks = s.dose_checks.filter((c) => c.checked_by !== "jieun");
      s.self_reports = s.self_reports.filter((r) => r.reported_by !== "jieun");
    });
    const before = [store.symptoms.length, store.self_reports.length];
    await expect(repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 2, started_on: TODAY, note: "", include_in_card: true })).rejects.toMatchObject({ code: "forbidden" });
    await expect(repo.addSelfReport("p-youngsoo", { category: "allergy", content: "가상", include_in_card: true })).rejects.toBeInstanceOf(DataAccessError);
    await expect(repo.setSymptomInCard(store.symptoms[1].id, true)).rejects.toMatchObject({ code: "forbidden" });
    expect([store.symptoms.length, store.self_reports.length]).toEqual(before);
    expect(store.symptoms[1].include_in_card).toBe(false);
  });

  it("F-02-R1 입력 검사: 강도 0~10, 메모 1,000자 이하, 자가 보고 1~500자", async () => {
    const { repo } = demo();
    await expect(repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 11, started_on: TODAY, note: "", include_in_card: false })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 1, started_on: TODAY, note: "가".repeat(1001), include_in_card: false })).rejects.toMatchObject({ code: "invalid" });
    await expect(repo.addSymptom("p-youngsoo", { body_part: "허리", severity: 1, started_on: TODAY, note: "가".repeat(1000), include_in_card: false })).resolves.toBeDefined();
    await expect(repo.addSelfReport("p-youngsoo", { category: "allergy", content: "  ", include_in_card: false })).rejects.toMatchObject({ code: "invalid" });
  });

  it("AC-F02-3 메모 저장 뒤 화면을 다시 열면 질환명·진료과 추천 문구가 0건", async () => {
    const { repo } = demo();
    await repo.addSymptom("p-youngsoo", { body_part: "가슴", severity: 6, started_on: TODAY, note: "숨이 차다고 함", include_in_card: true });
    const profile = (await repo.listProfiles()).find((p) => p.profile.id === "p-youngsoo")!;
    const out = html(<SymptomsScreen selected={profile} symptoms={await repo.listSymptoms("p-youngsoo")} today={TODAY} notice={ko.demo.notices.symptom_saved} addSymptom={noop} toggleInCard={noop} />);
    expect(out).toContain("숨이 차다고 함");
    const text = out.replace(/<[^>]+>/g, " ");
    for (const word of ["추천", "진료과", "질환", "의심", "가능성", "진단", "내과", "외과"]) expect(text).not.toContain(word);
  });

  it("F-02-R1·R2 화면: 부위 선택 목록+자유 입력, 메모 1,000자, 카드 포함 기본 꺼짐·메모마다 토글(편집 권한만)", async () => {
    const { repo } = demo();
    const profile = (await repo.listProfiles()).find((p) => p.profile.id === "p-youngsoo")!;
    const symptoms = await repo.listSymptoms("p-youngsoo");
    const out = html(<SymptomsScreen selected={profile} symptoms={symptoms} today={TODAY} notice={null} addSymptom={noop} toggleInCard={noop} />);
    expect(out).toContain('list="body-parts"');
    expect(out).toContain('<datalist id="body-parts">');
    expect(out).toContain('maxLength="1000"');
    expect(out).toContain('<input type="checkbox" class="size-6" name="include_in_card"/>'); // 기본 꺼짐(checked 없음)
    expect(count(out, 'data-testid="symptom-toggle"')).toBe(symptoms.length);
    expect(out).toContain(ko.demo.symptoms.putInCard);
    expect(out).toContain(ko.demo.symptoms.takeOutOfCard);
    const ro = html(<SymptomsScreen selected={{ ...profile, can_edit: false }} symptoms={symptoms} today={TODAY} notice={null} addSymptom={noop} toggleInCard={noop} />);
    expect(count(ro, 'data-testid="symptom-toggle"')).toBe(0);

    const reports = await repo.listSelfReports("p-youngsoo");
    const sr = html(<SelfReportsScreen selected={profile} reports={reports} addReport={noop} toggleInCard={noop} />);
    expect(sr).toContain('name="category"');
    expect(count(sr, 'data-testid="self-report-toggle"')).toBe(reports.length);
  });
});
