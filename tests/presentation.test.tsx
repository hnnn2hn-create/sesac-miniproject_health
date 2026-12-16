import { NextRequest, NextResponse } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import Index from "@/app/page";
import PresentationPage from "@/app/presentation/page";
import { proxy } from "@/proxy";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/supabase/proxy", () => ({ updateSession: mocks.session }));
afterEach(() => { vi.unstubAllEnvs(); mocks.session.mockReset(); });

it("발표용 내 건강 기록은 여섯 항목과 가상 인물 정보를 표시한다", () => {
  const html = renderToStaticMarkup(<PresentationPage />);
  for (const caption of [
    "70세", "남성", "발표용 가상 인물", "고혈압", "당뇨병", "대장암 수술", "10년 전", "갑각류",
    "과거력", "수술력·입원력", "투약력", "알레르기력", "가족력", "사회력",
    "담낭암", "고지혈증", "흡연", "음주",
  ]) expect(html).toContain(caption);
  expect(html).not.toContain("<form");
});

it("발표 모드는 첫 화면에서 가상 프로필을 열고 실제 홈의 세션 검사는 유지한다", async () => {
  vi.stubEnv("PRESENTATION_HOME", "1");
  expect(() => Index()).toThrow(/NEXT_REDIRECT/);
  try { Index(); } catch (error) {
    expect(error).toMatchObject({ digest: expect.stringContaining(";/presentation;") });
  }

  for (const path of ["/", "/presentation"]) {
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
});
