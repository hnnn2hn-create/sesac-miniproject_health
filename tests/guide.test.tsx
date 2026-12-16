import { NextRequest, NextResponse } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import Index from "@/app/page";
import GuidePage from "@/app/guide/page";
import LegacyPresentationPage from "@/app/presentation/page";
import { proxy } from "@/proxy";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/supabase/proxy", () => ({ updateSession: mocks.session }));
afterEach(() => { vi.unstubAllEnvs(); mocks.session.mockReset(); });

it("사용설명서는 다섯 가지 사용 단계와 여섯 가지 가상 건강 이력을 보여 준다", () => {
  const html = renderToStaticMarkup(<GuidePage />);
  for (const caption of [
    "70세", "남성", "가상 인물 예시", "고혈압", "당뇨병", "대장암 수술", "10년 전", "갑각류",
    "과거력", "수술력·입원력", "투약력", "알레르기력", "가족력", "사회력",
    "담낭암", "고지혈증", "흡연", "음주",
  ]) expect(html).toContain(caption);
  expect(html.match(/<details/g)).toHaveLength(5);
  expect(html).toContain("처방전 찍고 개인정보 가리기");
  expect(html).toContain("타임라인에서 이전 진료 찾기");
  expect(html).toContain("진료 전 1장 요약 보여 주기");
  expect(html).toContain('href="/start"');
  expect(html).toContain('href="#example-history"');
  expect(html).not.toContain("<form");
});

it("가이드와 이전 주소는 로그인 없이 열리고 실제 홈의 세션 검사는 유지된다", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubEnv("PRESENTATION_HOME", "1");
  expect(() => Index()).toThrow(/NEXT_REDIRECT/);
  try { Index(); } catch (error) {
    expect(error).toMatchObject({ digest: expect.stringContaining(";/guide;") });
  }

  try { LegacyPresentationPage(); } catch (error) {
    expect(error).toMatchObject({ digest: expect.stringContaining(";/guide;") });
  }
  for (const path of ["/", "/guide", "/presentation"]) {
    expect((await proxy(new NextRequest("http://localhost" + path))).status).toBe(200);
  }
  expect(mocks.session).not.toHaveBeenCalled();
  mocks.session.mockReturnValue(NextResponse.next());
  await proxy(new NextRequest("http://localhost/home"));
  expect(mocks.session).toHaveBeenCalledOnce();

  vi.stubEnv("PRESENTATION_HOME", "");
  try { Index(); } catch (error) {
    expect(error).toMatchObject({ digest: expect.stringContaining(";/home;") });
  }

  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  try { Index(); } catch (error) {
    expect(error).toMatchObject({ digest: expect.stringContaining(";/guide;") });
  }
});
