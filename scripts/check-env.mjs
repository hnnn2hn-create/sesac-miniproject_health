// @ts-check
// 로컬 점검(npm run check 첫 단계).
// 1) PRD 6.5 ACC-4: 소스에 허용된 2개 외의 NEXT_PUBLIC_ 변수가 있으면 실패한다.
// 2) PRD NFR-04: RLS 우회 키(service role)는 허용 경로 2개(워커 모듈 lib/worker/, 서명 URL 모듈 lib/server/signed-url.ts) 밖에서 쓰지 않는다.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ALLOWED_PUBLIC_VARS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
export const SERVICE_ROLE_ALLOWED_DIR = "lib/worker/";
export const SERVICE_ROLE_ALLOWED_FILE = "lib/server/signed-url.ts";

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".omc", ".claude", "docs", "out", "supabase"]);
const CODE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const ENV_FILE = /^\.env(?:\..+)?$/;
const PUBLIC_VAR = /NEXT_PUBLIC_[A-Z0-9_]+/g;
const SERVICE_ROLE = /service[_-]?role/i;
const SELF = "scripts/check-env.mjs";

/**
 * @param {{ path: string; content: string }[]} files 저장소 기준 상대 경로('/' 구분)와 내용
 * @returns {string[]} 위반 목록(비어 있으면 통과)
 */
export function findViolations(files) {
  /** @type {string[]} */
  const violations = [];
  for (const { path, content } of files) {
    if (path === SELF) continue;
    for (const match of content.matchAll(PUBLIC_VAR)) {
      if (!ALLOWED_PUBLIC_VARS.includes(match[0])) {
        violations.push(`${path}: 허용되지 않은 공개 변수 ${match[0]} (ACC-4)`);
      }
    }
    const isCode = CODE_EXT.test(path);
    const allowed = path.startsWith(SERVICE_ROLE_ALLOWED_DIR) || path === SERVICE_ROLE_ALLOWED_FILE;
    if (isCode && !allowed && SERVICE_ROLE.test(content)) {
      violations.push(`${path}: RLS 우회 키는 ${SERVICE_ROLE_ALLOWED_DIR}·${SERVICE_ROLE_ALLOWED_FILE}에서만 쓴다 (NFR-04)`);
    }
  }
  return violations;
}

/**
 * @param {string} root
 * @returns {{ path: string; content: string }[]}
 */
export function collectFiles(root) {
  /** @type {{ path: string; content: string }[]} */
  const files = [];
  const localBuild = join(root, ".data", "next-local");
  /** @param {string} dir */
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && full !== localBuild) walk(full);
      } else if (CODE_EXT.test(entry.name) || ENV_FILE.test(entry.name)) {
        files.push({ path: relative(root, full).split(sep).join("/"), content: readFileSync(full, "utf8") });
      }
    }
  };
  walk(root);
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const violations = findViolations(collectFiles(root));
  if (violations.length > 0) {
    console.error(`check:env 실패 (${violations.length}건)`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
  console.log("check:env 통과: 공개 변수 2개만 사용, RLS 우회 키 위치 고정");
}
