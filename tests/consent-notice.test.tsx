import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ConsentPage from "@/app/consent/page";
import { grantConsent } from "@/app/consent/actions";

vi.mock("@/lib/supabase/server", () => ({
  getCurrentClaims: async () => ({
    claims: { sub: "demo" },
    supabase: {
      from: () => ({
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        maybeSingle: async () => ({ data: { id: "demo-profile" } }),
        order: async () => ({ data: [] }),
      }),
    },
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
