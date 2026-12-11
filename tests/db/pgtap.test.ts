import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgtap } from "@electric-sql/pglite-pgtap";
import { describe, expect, it } from "vitest";

// DB 테스트(PRD 9장 "로컬 개발 환경"): Docker 없이 빈 PGlite DB에 스텁과 마이그레이션을 처음부터 적용하고
// supabase/tests/*.test.sql(pgTAP)을 실행한다. 각 pgTAP 파일은 begin … rollback으로 서로 격리한다.

const root = fileURLToPath(new URL("../../", import.meta.url));
const migrationsDir = join(root, "supabase", "migrations");
const testsDir = join(root, "supabase", "tests");

const sqlFiles = (dir: string, pattern: RegExp) =>
  readdirSync(dir)
    .filter((name) => pattern.test(name))
    .sort();

type TapFile = { file: string; lines: string[]; error?: string };

async function runPgTap(): Promise<{ setupError?: string; files: TapFile[] }> {
  const db = await PGlite.create({ extensions: { pgtap } });
  try {
    try {
      await db.exec(readFileSync(join(testsDir, "_stub_supabase.sql"), "utf8"));
      for (const name of sqlFiles(migrationsDir, /\.sql$/)) {
        await db.exec(readFileSync(join(migrationsDir, name), "utf8"));
      }
      await db.exec("create extension if not exists pgtap;");
    } catch (error) {
      return { setupError: String(error), files: [] };
    }

    const files: TapFile[] = [];
    for (const file of sqlFiles(testsDir, /^[^_].*\.test\.sql$/)) {
      try {
        const results = await db.exec(readFileSync(join(testsDir, file), "utf8"));
        const lines = results
          .flatMap((result) => result.rows.map((row) => String(Object.values(row)[0] ?? "")))
          .flatMap((value) => value.split("\n"));
        files.push({ file, lines });
      } catch (error) {
        await db.exec("rollback;").catch(() => undefined);
        files.push({ file, lines: [], error: String(error) });
      }
    }
    return { files };
  } finally {
    await db.close();
  }
}

const run = await runPgTap();

describe("DB 마이그레이션", () => {
  it("빈 PGlite DB에 스텁과 마이그레이션을 처음부터 적용", () => {
    expect(run.setupError).toBeUndefined();
  });
});

for (const { file, lines, error } of run.files) {
  describe(`pgTAP ${file}`, () => {
    const assertions = lines.filter((line) => /^(not )?ok \d+/.test(line));
    const plan = lines.find((line) => /^1\.\.\d+$/.test(line));

    it("오류 없이 계획한 수만큼 실행", () => {
      expect(error).toBeUndefined();
      expect(plan).toBeDefined();
      expect(assertions.length).toBe(Number(plan?.slice(3)));
      expect(lines.filter((line) => line.startsWith("# Looks like"))).toEqual([]);
    });

    for (const line of assertions) {
      const name = line.replace(/^(not )?ok \d+ - /, "");
      it(name, () => {
        // 실패 줄 바로 뒤의 '#' 진단 줄(have/want)을 실패 메시지에 붙인다
        const rest = lines.slice(lines.indexOf(line) + 1);
        const end = rest.findIndex((l) => !l.startsWith("#"));
        const diagnostics = end === -1 ? rest : rest.slice(0, end);
        expect(line.startsWith("ok "), [line, ...diagnostics].join("\n")).toBe(true);
      });
    }
  });
}
