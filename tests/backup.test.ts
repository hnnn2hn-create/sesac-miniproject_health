import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgDump } from "@electric-sql/pglite-tools/pg_dump";
import { it, expect } from "vitest";
import { seal, unseal, prune } from "@/lib/server/backup";

it("NFR-16 로컬 pg_dump 암호화·변조 거부·빈 DB 복원", async () => {
  const key = randomBytes(32);
  const source = await PGlite.create();
  const target = await PGlite.create();
  try {
    await source.exec("CREATE TABLE demo(id int primary key, label text); INSERT INTO demo VALUES (1,'가상처방전')");
    const dump = await pgDump({ pg: source });
    const file = seal(Buffer.from(await dump.arrayBuffer()), key);
    expect(file.includes("가상처방전")).toBe(false);
    // psql 전용 메타 명령은 SQL 실행기에서 제외한다.
    const sql = unseal(file, key).toString().replace(/^\\(?:un)?restrict .*$/gm, "");
    await target.exec(sql);
    expect((await target.query("SELECT * FROM public.demo")).rows).toEqual([{ id: 1, label: "가상처방전" }]);
    file[file.length - 1] ^= 1;
    expect(() => unseal(file, key)).toThrow();
  } finally {
    await source.close();
    await target.close();
  }
}, 60000);

it("NFR-16 7일이 지난 전용 백업 파일만 삭제한다", () => {
  const dir = mkdtempSync(join(tmpdir(), "hn-test-"));
  const now = Date.now();
  const cutoff = now - 7 * 86400000;
  const recent = "health-" + (cutoff + 1) + ".sql.enc";
  try {
    for (const name of ["keep", recent, "health-" + cutoff + ".sql.enc"]) writeFileSync(join(dir, name), "");
    prune(dir, now);
    expect(readdirSync(dir).sort()).toEqual([recent, "keep"]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
