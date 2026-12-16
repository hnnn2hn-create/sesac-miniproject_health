import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { prune, seal, unseal } from "../lib/server/backup";

function run() {
  const { BACKUP_DIR, BACKUP_KEY_HEX, ...env } = process.env;
  if (!BACKUP_DIR || !isAbsolute(BACKUP_DIR)) throw Error();
  const dir = realpathSync(BACKUP_DIR);
  const rel = relative(realpathSync("."), dir);
  if (!isAbsolute(rel) && !rel.startsWith("..\\") && !rel.startsWith("../")) throw Error();
  const now = Date.now();
  // 덤프 실패일에도 만료된 파일은 남기지 않는다.
  prune(dir, now);
  if (!BACKUP_KEY_HEX || !/^[a-f0-9]{64}$/i.test(BACKUP_KEY_HEX)) throw Error();
  const key = Buffer.from(BACKUP_KEY_HEX, "hex");
  const cli = require.resolve("supabase/package.json");
  const parts = [["--keep-comments"], ["--data-only"]].map(flags => {
    const sql = execFileSync(process.execPath, [
      join(cli, "../dist/supabase.js"), "db", "dump", "--remote", ...flags,
    ], { env, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024, windowsHide: true });
    if (!sql.includes("SET ") || !sql.includes("PostgreSQL database dump complete")) throw Error();
    return sql;
  });
  const dump = Buffer.concat([parts[0], Buffer.from("\n"), parts[1]]);
  const file = join(dir, "health-" + now + ".sql.enc");
  writeFileSync(file, seal(dump, key), { flag: "wx", mode: 0o600 });
  if (!unseal(readFileSync(file), key).equals(dump)) throw Error();
  console.log(new Date(now).toISOString(), "백업 검증 성공");
}

try {
  run();
} catch {
  // CLI 오류 객체에 덤프나 접속 정보가 포함될 수 있다.
  console.error(new Date().toISOString(), "백업 실패. 저장소·키·연결·덤프 형식을 확인하세요.");
  process.exitCode = 1;
}
