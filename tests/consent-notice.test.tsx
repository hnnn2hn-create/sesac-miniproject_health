import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ConsentPage from "@/app/consent/page";
import { grantConsent } from "@/app/consent/actions";

// 체인을 그대로 흉내 내는 가짜 쿼리. select·eq·in·order는 자기 자신을 돌려주고,
// await하면 consents 결과({ data: [], error: null })가 된다.
function fakeQuery() {
  return {
    select() { return this; },
    eq() { return this; },
    in() { return this; },
    is() { return this; },
    order() { return this; },
    maybeSingle: async () => ({ data: { id: "demo-profile" }, error: null }),
    then<T>(resolve: (value: { data: unknown[]; error: null }) => T) {
      return Promise.resolve({ data: [], error: null }).then(resolve);
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({
    claims: { sub: "demo" },
    supabase: { from: () => fakeQuery() },
  }),
}));

it("PRD 6.3 온보딩 상단 면책 원문과 필수 확인, 누락 시 약관 저장 차단", async () => {
  const html = renderToStaticMarkup(await ConsentPage({ searchParams: Promise.resolve({}) }));
  const notice = "건강내비는 서류 내용을 기록·정리·전달하는 도구이며 진단이나 치료 권고를 하지 않습니다";
  expect(html).toContain(notice);
  expect(html.indexOf(notice)).toBeLessThan(html.indexOf("<form"));
  expect(html).toMatch(/<input(?=[^>]*name="acknowledged")(?=[^>]*required)[^>]*>/);
  const form = new FormData();
  form.set("type", "terms");
  await expect(grantConsent(form)).rejects.toMatchObject({ digest: expect.stringContaining("/consent?error=invalidInput") });
});
