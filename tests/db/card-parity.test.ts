// AC-F04-2 결정성: DB 집계(public.build_card → private.card_blocks)와 앱 집계(lib/card/aggregate.ts buildCard)가
// 같은 확정 데이터·같은 as_of에서 generated_at을 뺀 카드 전체와 해시가 같은지 본다(S3-2 스냅샷은 DB 쪽을 쓴다).
// 빈 PGlite DB에 마이그레이션을 처음부터 적용하고, 블록 상한·약 분류 경계·미확인 기록·카드 포함 토글을 모두 담은 데이터를 넣는다.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCard, cardHash, type CardInput, type PreVisitCard } from "@/lib/card/aggregate";
import type { HealthRecord, Medication, SelfReport, Symptom } from "@/lib/data/types";

const root = fileURLToPath(new URL("../../", import.meta.url));
const USER = "00000000-0000-0000-0000-0000000000aa";
const PROFILE = "10000000-0000-0000-0000-0000000000aa";
const DOC = "20000000-0000-0000-0000-0000000000aa";
const uuid = (prefix: string, i: number) => `${prefix}000000-0000-0000-0000-${String(i).padStart(12, "0")}`;

let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(join(root, "supabase", "tests", "_stub_supabase.sql"), "utf8"));
  const dir = join(root, "supabase", "migrations");
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, name), "utf8"));
  }
  await db.exec(`
    insert into auth.users (id, email) values ('${USER}', 'parity@example.test');
    insert into public.profiles (id, account_user_id, display_name, birth_date) values ('${PROFILE}', '${USER}', '대조', '1950-01-01');
    insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by)
      values ('${PROFILE}', '${USER}', true, true, true, true, '${USER}');
    insert into public.consents (profile_id, granted_by_user_id, type, version) values ('${PROFILE}', '${USER}', 'sensitive', 'v1');
    insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked)
      values ('${DOC}', '${PROFILE}', '${USER}', 'prescription', 'model', 'confirmed', true);
  `);
  // 기록 60건: 유형 5종 순환, 10건마다 미확인, 같은 날짜 여러 건(정렬 동점 처리), 기관 null 섞음, as_of 뒤 날짜 포함
  const types = ["visit", "prescription", "diagnosis", "surgery", "test"];
  const recs = Array.from({ length: 60 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 11, 14) - Math.floor(i / 2) * 86_400_000).toISOString().slice(0, 10);
    return `('${uuid("40", i)}', '${PROFILE}', '${types[i % 5]}', '${day}', ${i % 7 === 0 ? "null" : `'가상의원${i % 3}'`}, '기록 ${i}', ${i % 4 === 0 ? "'IM'" : "null"}, ${i % 10 !== 9}, '${DOC}')`;
  });
  await db.exec(`insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, department_code, user_confirmed, source_document_id)
    values ${recs.join(",\n")};`);
  // 약 30개: 상태·종료일·확인일·출처 조합
  const statuses = ["active", "active", "active", "unknown", "ended", "stopped_by_user"];
  const meds = Array.from({ length: 30 }, (_, i) => {
    const start = new Date(Date.UTC(2026, 8, 1) + i * 3 * 86_400_000).toISOString().slice(0, 10);
    const end = i % 5 === 0 ? "null" : `'${new Date(Date.UTC(2026, 8, 1) + (i * 3 + 20 + (i % 4) * 30) * 86_400_000).toISOString().slice(0, 10)}'`;
    const confirmed = new Date(Date.UTC(2026, 8, 1, 15 + (i % 3) * 4) + i * 3 * 86_400_000).toISOString();
    const self = i % 11 === 10;
    const sources = self ? "'{}'" : `array['${uuid("40", i)}', '${uuid("40", (i + 7) % 40)}']::uuid[]`;
    return `('${uuid("50", i)}', '${PROFILE}', ${sources}, '${self ? "self_report" : "document"}', ${i % 2 === 0}, '가상정 ${i}', ${i % 6 === 0 ? "null" : String(0.5 * ((i % 3) + 1))}, '정', ${(i % 3) + 1}, ${i % 9 === 0}, '${start}', ${end}, '${statuses[i % 6]}', '${confirmed}')`;
  });
  await db.exec(`insert into public.medications (id, profile_id, source_record_ids, source_kind, include_in_card, drug_name_raw, dose_per_time, dose_unit,
      times_per_day, is_prn, course_start, expected_end_date, status, status_confirmed_at)
    values ${meds.join(",\n")};`);
  const reports = Array.from({ length: 14 }, (_, i) =>
    `('${uuid("70", i)}', '${PROFILE}', '${["allergy", "past_history", "surgery_history", "other"][i % 4]}', '가상 보고 ${i}', '${USER}', '${new Date(Date.UTC(2026, 10, 1, 14 + (i % 5)) + Math.floor(i / 2) * 86_400_000).toISOString()}', ${i % 5 !== 4})`,
  );
  await db.exec(`insert into public.self_reports (id, profile_id, category, content, reported_by, reported_at, include_in_card) values ${reports.join(",\n")};`);
  const notes = Array.from({ length: 9 }, (_, i) =>
    `('${uuid("60", i)}', '${PROFILE}', '부위${i}', ${i % 11}, '${new Date(Date.UTC(2026, 11, 1) + Math.floor(i / 2) * 86_400_000).toISOString().slice(0, 10)}', '메모 ${i}', ${i % 4 !== 3})`,
  );
  await db.exec(`insert into public.symptoms (id, profile_id, body_part, severity, started_on, note, include_in_card) values ${notes.join(",\n")};`);
  // 마이그레이션이 늘어 전체 실행(병렬) 중에는 기본 10초를 넘을 수 있다(timeline-perf와 같은 여유).
}, 120_000);

afterAll(async () => {
  await db?.close();
});

async function appInput(): Promise<CardInput> {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));
  const records = await db.query<HealthRecord>(
    `select id, profile_id, record_type, occurred_on::text, institution_name, title, department_code, department_raw, department_source,
            user_confirmed, source_document_id from public.records where profile_id = $1`,
    [PROFILE],
  );
  const meds = await db.query<Medication & { dose_per_time: string | null }>(
    `select id, profile_id, source_record_ids::text[] as source_record_ids, source_kind, include_in_card, drug_name_raw, dose_per_time::text, dose_unit,
            times_per_day, total_days, instructions_raw, is_prn, course_start::text, expected_end_date::text, status, status_confirmed_at
     from public.medications where profile_id = $1`,
    [PROFILE],
  );
  const reports = await db.query<SelfReport>(
    `select id, profile_id, category, content, reported_by, reported_at, include_in_card from public.self_reports where profile_id = $1`,
    [PROFILE],
  );
  const symptoms = await db.query<Symptom>(
    `select id, profile_id, body_part, severity, started_on::text, note, include_in_card from public.symptoms where profile_id = $1`,
    [PROFILE],
  );
  return {
    records: records.rows,
    medications: meds.rows.map((m) => ({
      ...m,
      dose_per_time: m.dose_per_time === null ? null : Number(m.dose_per_time),
      status_confirmed_at: iso(m.status_confirmed_at),
    })),
    selfReports: reports.rows.map((r) => ({ ...r, reported_at: iso(r.reported_at) })),
    symptoms: symptoms.rows,
  };
}

async function dbCard(asOf: Date): Promise<PreVisitCard> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USER}', false);`);
  try {
    const r = await db.query<{ card: PreVisitCard }>("select public.build_card($1, $2) as card", [PROFILE, asOf.toISOString()]);
    return r.rows[0].card;
  } finally {
    await db.exec("reset role;");
  }
}

// as_of: 약 분류 경계가 바뀌는 여러 시점(KST 자정 직전·직후 포함)
const AS_OFS = ["2026-12-11T03:00:00Z", "2026-12-15T14:59:59Z", "2026-12-15T15:00:00Z", "2026-10-20T00:00:00Z", "2027-01-31T10:00:00Z"];

describe("S3-1 카드 집계 DB·앱 일치(AC-F04-2)", () => {
  for (const at of AS_OFS) {
    it(`AC-F04-2 as_of ${at}: DB 카드와 앱 카드가 같고 해시가 같다`, async () => {
      const asOf = new Date(at);
      const fromDb = await dbCard(asOf);
      const fromApp = buildCard(await appInput(), asOf);
      expect(typeof fromDb.generated_at).toBe("string");
      const rest: PreVisitCard = { ...fromDb };
      delete rest.generated_at;
      expect(rest).toEqual(fromApp);
      expect(cardHash(fromDb)).toBe(cardHash(fromApp));
    });
  }

  it("대조 데이터가 모든 분기를 지난다(블록 상한 초과·약 분류 3종·미확인 기록)", async () => {
    const card = await dbCard(new Date(AS_OFS[0]));
    const { a, a_review, b, c, d, e } = card.blocks;
    expect(a.items.length).toBeGreaterThan(0);
    expect(new Set(a_review.items.map((m) => m.reason))).toEqual(new Set(["unknown", "reconfirm", "ended"]));
    expect([b.more > 0, c.more > 0, d.more > 0, e.more > 0]).toEqual([true, true, true, true]);
    expect(JSON.stringify(card)).not.toContain(uuid("40", 9)); // 미확인 기록
  });

  it("AC-F04-2 DB에서 두 번 만들어도(실행 시각이 달라도) generated_at을 뺀 해시가 같다", async () => {
    const asOf = new Date(AS_OFS[0]);
    const first = await dbCard(asOf);
    await new Promise((r) => setTimeout(r, 1100));
    const second = await dbCard(asOf);
    expect(cardHash(first)).toBe(cardHash(second));
  });
});
