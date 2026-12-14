import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { collectFiles, findViolations } from "../scripts/check-env.mjs";

// 테스트 소스 자체가 점검에 걸리지 않도록 금지 이름은 조각을 이어 만든다.
const PREFIX = "NEXT_" + "PUBLIC_";
const SERVICE_KEY = "SUPABASE_SERVICE_" + "ROLE_KEY";

describe("npm run check: 공개 변수·RLS 우회 키 검사", () => {
  it("ACC-4 허용된 공개 변수 2개만 쓰면 통과", () => {
    const files = [{ path: "lib/a.ts", content: `process.env.${PREFIX}SUPABASE_URL; process.env.${PREFIX}SUPABASE_ANON_KEY` }];
    expect(findViolations(files)).toEqual([]);
  });

  it("ACC-4 다른 공개 변수가 있으면 실패", () => {
    const files = [{ path: "app/page.tsx", content: `process.env.${PREFIX}LLM_API_KEY` }];
    const violations = findViolations(files);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain(`${PREFIX}LLM_API_KEY`);
  });

  it("ACC-4 .env 파일의 다른 공개 변수도 실패", () => {
    const files = [{ path: ".env.local", content: `${PREFIX}SECRET=1` }];
    expect(findViolations(files)).toHaveLength(1);
  });

  it("NFR-04 lib/worker/ 밖에서 RLS 우회 키를 쓰면 실패", () => {
    const files = [{ path: "app/api/x/route.ts", content: `process.env.${SERVICE_KEY}` }];
    expect(findViolations(files)[0]).toContain("NFR-04");
  });

  it("NFR-04 lib/worker/ 안에서는 RLS 우회 키 허용", () => {
    const files = [{ path: "lib/worker/admin.ts", content: `process.env.${SERVICE_KEY}` }];
    expect(findViolations(files)).toEqual([]);
  });

  it("NFR-04 서명 URL 전용 모듈(lib/server/signed-url.ts)은 허용, 같은 폴더의 다른 파일은 실패", () => {
    expect(findViolations([{ path: "lib/server/signed-url.ts", content: `process.env.${SERVICE_KEY}` }])).toEqual([]);
    expect(findViolations([{ path: "lib/server/other.ts", content: `process.env.${SERVICE_KEY}` }])[0]).toContain("NFR-04");
  });

  it("현재 저장소 소스는 검사를 통과", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    expect(findViolations(collectFiles(root))).toEqual([]);
  });
});
