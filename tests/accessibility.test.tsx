// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import axe from "axe-core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect, vi, afterEach } from "vitest";
import { DoseCheckButton } from "@/components/demo/dose-check-button";
import { UploadScreen } from "@/components/demo/screens/upload";
import { MedsScreen } from "@/components/demo/screens/meds";
import { SummaryCardScreen } from "@/components/demo/screens/records";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import { buildStore } from "@/lib/demo/seed";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("E5 오프라인은 제출하지 않고 연결되면 편집 가능한 체크만 복구한다", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const form = document.createElement("form");
  document.body.append(form);
  const submit = vi.fn((event: Event) => event.preventDefault());
  form.onsubmit = submit;
  const root = createRoot(form);
  try {
    await act(() => root.render(<><DoseCheckButton disabled={false} /><DoseCheckButton disabled /></>));
    const [check, locked] = form.querySelectorAll("button");
    expect(check.disabled).toBe(false);
    online.mockReturnValue(false);
    await act(() => { window.dispatchEvent(new Event("offline")); });
    expect(check.disabled).toBe(true);
    expect(form.textContent).toContain("연결 후 체크");
    check.click();
    online.mockReturnValue(true);
    await act(() => { window.dispatchEvent(new Event("online")); });
    expect(submit).not.toHaveBeenCalled();
    expect(check.disabled).toBe(false);
    expect(locked.disabled).toBe(true);
    expect(form.textContent).not.toContain("연결 후 체크");
  } finally {
    await act(() => root.unmount());
  }
});

it("NFR-13 S1 서류·S2 카드·S3 복약 화면 axe 치명적 위반 0건", async () => {
  const today = "2026-12-11";
  const now = new Date(today + "T08:10:00+09:00");
  const seed = buildStore(JSON.parse(readFileSync("seed/demo.json", "utf8")), today);
  if (!seed.ok) throw Error(seed.errors.join());
  const repo = createMemoryRepository(seed.store, { now: () => now });
  const id = "p-youngsoo";
  const selected = (await repo.listProfiles()).find(p => p.profile.id === id)!;
  const noop = async () => {};
  document.documentElement.lang = "ko";
  document.title = ko.appName;
  const screens = {
    S1: <UploadScreen profileId={id} profileName="김영수" canEdit />,
    S2: <SummaryCardScreen selected={selected} today={today} card={await repo.getCard(id, now)} />,
    S3: <MedsScreen selected={selected} today={today} now={now.toISOString()} userId="u-jieun"
      medications={await repo.listMedications(id)} doses={await repo.listDosesOn(id, today)}
      notice={null} checkDose={noop} cancelDose={noop} answerRecheck={noop} />,
  };
  for (const [scenario, screen] of Object.entries(screens)) {
    document.body.innerHTML = renderToStaticMarkup(<main>{screen}</main>);
    // jsdom은 레이아웃이 없다. 색 대비는 theme-contrast.test.ts에서 계산한다.
    const result = await axe.run(document, { rules: { "color-contrast": { enabled: false } } });
    expect(result.passes.length).toBeGreaterThan(0);
    expect(result.violations.filter(v => v.impact === "critical")
      .flatMap(v => v.nodes.map(n => [scenario, v.id, n.target]))).toEqual([]);
  }
}, 20000);
