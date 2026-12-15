// AC-F03-4: 기록 200건 프로필에서 타임라인 첫 화면 p95 ≤ 1.5초(목표치).
// 측정 구간(1회): 사용자 세션 역할로 records·확인 대기 documents 조회(RLS, records_profile_id_idx)
// → buildTimeline(필터·묶음·선택지) → TimelineScreen 서버 렌더링. 빈 PGlite DB에 마이그레이션을 처음부터 적용한다.
// 네트워크·호스팅 지연은 들어가지 않는다(실제 Supabase 측정은 클라우드 연결 증분, docs/verification/S2-3.md).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TimelineScreen } from "@/components/demo/screens/records";
import type { AccessibleProfile, HealthDocument, HealthRecord } from "@/lib/data/types";
import { buildTimeline, EMPTY_FILTER } from "@/lib/records/timeline";

const root = fileURLToPath(new URL("../../", import.meta.url));
const RUNS = 20;
const WARMUP = 3;
const P95_TARGET_MS = 1500;

const USER = "00000000-0000-0000-0000-0000000000aa";
const PROFILE = "10000000-0000-0000-0000-0000000000aa";
const DOC = "20000000-0000-0000-0000-0000000000aa";
const CODES = ["IM", "IM-CARD", "IM-GI", "OS", "ENT", "DER", null];

async function setupDb(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(readFileSync(join(root, "supabase", "tests", "_stub_supabase.sql"), "utf8"));
  const dir = join(root, "supabase", "migrations");
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, name), "utf8"));
  }
  await db.exec(`
    insert into auth.users (id, email) values ('${USER}', 'perf@example.test');
    insert into public.profiles (id, account_user_id, display_name, birth_date) values ('${PROFILE}', '${USER}', '측정', '1950-01-01');
    insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by)
      values ('${PROFILE}', '${USER}', true, true, true, true, '${USER}');
    insert into public.consents (profile_id, granted_by_user_id, type, version) values ('${PROFILE}', '${USER}', 'sensitive', 'v1');
    insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked)
      values ('${DOC}', '${PROFILE}', '${USER}', 'prescription', 'model', 'confirmed', true);
  `);
  const values = Array.from({ length: 200 }, (_, i) => {
    const code = CODES[i % CODES.length];
    const day = new Date(Date.UTC(2026, 11, 1) - i * 86_400_000).toISOString().slice(0, 10);
    return `('${PROFILE}', 'prescription', '${day}', '가상의원${i % 9}', '처방 ${i}', ${code ? `'${code}'` : "null"}, ${code ? "'document'" : "null"}, ${i % 10 !== 0}, '${DOC}')`;
  });
  await db.exec(`insert into public.records (profile_id, record_type, occurred_on, institution_name, title, department_code, department_source, user_confirmed, source_document_id)
    values ${values.join(",\n")};`);
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${USER}', false);`);
  return db;
}

const selected: AccessibleProfile = {
  profile: { id: PROFILE, account_user_id: USER, display_name: "측정", birth_date: "1950-01-01" } as AccessibleProfile["profile"],
  is_self: true,
  can_edit: true,
  relation_label: null,
};

async function firstScreen(db: PGlite): Promise<string> {
  const records = await db.query<HealthRecord>(
    `select id, profile_id, record_type, occurred_on::text, institution_name, title, department_code, department_raw,
            department_source, user_confirmed, source_document_id
     from public.records where profile_id = $1 order by occurred_on desc`,
    [PROFILE],
  );
  const pending = await db.query<HealthDocument>(
    `select id, profile_id, document_type, status, issued_at::text, institution_name
     from public.documents where profile_id = $1
       and (status in ('needs_review', 'manual') or (status = 'failed' and failure_code = 'extract_failed'))`,
    [PROFILE],
  );
  const view = buildTimeline({ records: records.rows, pending: pending.rows }, EMPTY_FILTER);
  return renderToStaticMarkup(
    <TimelineScreen
      selected={selected}
      groups={view.groups}
      departments={view.departments}
      institutions={view.institutions}
      total={view.total}
      assign={async () => {}}
    />,
  );
}

describe("타임라인 성능", () => {
  it("AC-F03-4 기록 200건 프로필 타임라인 첫 화면 p95 ≤ 1.5초(PGlite·RLS·서버 렌더링)", async () => {
    const db = await setupDb();
    try {
      const first = await firstScreen(db);
      expect((first.match(/data-testid="timeline-record"/g) ?? []).length).toBe(200);
      for (let i = 0; i < WARMUP; i++) await firstScreen(db);
      const times: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const t0 = performance.now();
        await firstScreen(db);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const p95 = times[Math.ceil(RUNS * 0.95) - 1];
      if (process.env.AC_F03_4_REPORT) {
        console.info(`[AC-F03-4] runs=${RUNS} p50=${times[Math.floor(RUNS / 2)].toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${times.at(-1)!.toFixed(1)}ms`);
      }
      expect(p95).toBeLessThanOrEqual(P95_TARGET_MS);
    } finally {
      await db.close();
    }
  }, 120_000);
});
