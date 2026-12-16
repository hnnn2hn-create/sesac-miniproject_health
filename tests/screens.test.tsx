// [MVP 전용 — 0b B-0에서 삭제] UI-2: 화면별 렌더링 테스트(시드 데이터 → 메모리 저장소 → 화면).
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/demo/app-shell";
import { HomeScreen } from "@/components/demo/screens/home";
import { MedScheduleScreen, MedsScreen } from "@/components/demo/screens/meds";
import { SelfReportsScreen, SymptomsScreen } from "@/components/demo/screens/notes";
import { FamilyScreen, NotificationsScreen, SettingsScreen } from "@/components/demo/screens/people";
import { RecordDetailScreen, SummaryCardScreen, TimelineScreen } from "@/components/demo/screens/records";
import { ShareScreen } from "@/components/demo/screens/share";
import { ReviewScreen } from "@/components/demo/screens/review";
import { UploadScreen } from "@/components/demo/screens/upload";
import { ko } from "@/lib/copy/ko";
import { createMemoryRepository } from "@/lib/data/memory";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { fakeExtract } from "@/lib/extraction/fake";
import { buildFieldRows } from "@/lib/extraction/validate";
import { scheduleStage } from "@/lib/meds/doses";
import { parseRegimen } from "@/lib/meds/regimen";
import { buildTimeline, EMPTY_FILTER, type TimelineFilter } from "@/lib/records/timeline";

const TODAY = "2026-12-11";
const noop = async () => {};

async function setup(mutate: (s: SeedInput) => void = () => {}, profileId = "p-youngsoo") {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  mutate(seed);
  const r = buildStore(seed, TODAY);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const repo = createMemoryRepository(r.store, { now: () => new Date("2026-12-11T03:00:00Z") });
  const profiles = await repo.listProfiles();
  const selected = profiles.find((p) => p.profile.id === profileId) ?? profiles[0];
  return { repo, me: await repo.getCurrentUser(), profiles, selected };
}

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

/** 글자가 label인 태그(button·a)의 속성 문자열. */
function attrsOf(out: string, tag: "button" | "a", label: string): string {
  const m = new RegExp(`<${tag}([^>]*)>${label}</${tag}>`).exec(out.replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/g, ""));
  if (!m) throw new Error(`<${tag}>${label} 없음`);
  return m[1];
}
const isDisabled = (attrs: string) => /\sdisabled=""/.test(attrs);

/** 김지은을 아버지 프로필 보기 전용으로(김지은이 남긴 체크·자가 보고는 뺀다). */
const jieunViewOnly = (s: SeedInput) => {
  s.family[0].preset = "view";
  s.dose_checks = s.dose_checks.filter((c) => c.checked_by !== "jieun");
  s.self_reports = s.self_reports.filter((r) => r.reported_by !== "jieun");
};

describe("UI-2 화면 틀(하단 탭·보는 사람 바꾸기)", () => {
  it("하단 탭 4개와 현재 탭 표시, 볼 수 있는 프로필만 전환 목록에 나온다", async () => {
    const ctx = await setup();
    const out = html(
      <AppShell profiles={ctx.profiles} selected={ctx.selected} active="meds" path="/meds" switchProfile={noop}>
        <p>본문</p>
      </AppShell>,
    );
    for (const t of Object.values(ko.demo.tabs)) expect(out).toContain(`>${t}</a>`);
    expect(attrsOf(out, "a", ko.demo.tabs.meds)).toContain('aria-current="page"');
    expect(attrsOf(out, "a", ko.demo.tabs.home)).not.toContain("aria-current");
    expect(out).toContain("김영수(가족)");
    expect(out).toContain("김지은(나)");
    expect(out).not.toContain("김지훈(나)");
    expect(out).toContain('href="/settings"');
    expect(out).toContain('href="/notifications"');
  });

  it("시드의 현재 사용자를 김지훈으로 바꾸면 그 사람 기준으로 바뀐다", async () => {
    const ctx = await setup((s) => (s.current_user = "jihun"), "p-jihun");
    const shell = html(
      <AppShell profiles={ctx.profiles} selected={ctx.selected} active="home" path="/home" switchProfile={noop}>
        <HomeScreen me={ctx.me} selected={ctx.selected} doses={[]} pendingDocs={[]} />
      </AppShell>,
    );
    expect(shell).toContain("김지훈님");
    expect(shell).toContain("김지훈(나)");
    expect(shell).toContain("김영수(가족)");
    expect(shell).not.toContain("김지은(나)");
  });
});

describe("UI-2 화면별 렌더링", () => {
  it("SCR-02 홈: 오늘 복약 요약·체크한 사람, 서류 찍기·요약 카드로 가는 길", async () => {
    const ctx = await setup();
    const doses = await ctx.repo.listDosesOn("p-youngsoo", TODAY);
    const out = html(<HomeScreen me={ctx.me} selected={ctx.selected} doses={doses} pendingDocs={[]} />);
    expect(out).toContain("김지은님");
    expect(out).toContain(ko.demo.home.doseSummary(1, 4));
    expect(out).toContain("✔ 체크함(김지훈, 08:00)");
    for (const href of ["/documents/new", "/card", "/meds", "/symptoms", "/self-reports"]) expect(out).toContain(`href="${href}"`);
  });

  it("SCR-02 홈: 보기 전용이면 서류 찍기 버튼이 비활성", async () => {
    const ctx = await setup(jieunViewOnly);
    const out = html(<HomeScreen me={ctx.me} selected={ctx.selected} doses={[]} pendingDocs={[]} />);
    expect(out).not.toContain('href="/documents/new"');
    expect(isDisabled(attrsOf(out, "button", ko.demo.home.takePhoto))).toBe(true);
  });

  it("SCR-03 서류 올리기: 유형 선택과 촬영·사진·PDF 고르기(HEIC는 accept에 넣지 않음)", () => {
    const up = html(<UploadScreen profileId="p-jieun" profileName="김지은의 기록" canEdit />);
    for (const label of [ko.demo.upload.camera, ko.demo.upload.gallery, ko.demo.upload.pdf]) expect(up).toContain(label);
    expect(up).toContain(`<option value="prescription" selected="">${ko.demo.upload.types.prescription}</option>`);
    expect(up).toContain('capture="environment"');
    expect(up).toContain('accept="application/pdf"');
    expect(up).not.toContain("image/heic");
    expect(up.match(/<input type="file"[^>]*>/g)?.every((t) => !isDisabled(t))).toBe(true);
  });

  it("SCR-03 서류 올리기: 보기 전용이면 고르기가 모두 꺼져 있다", () => {
    const up = html(<UploadScreen profileId="p-youngsoo" profileName="김영수의 기록" canEdit={false} />);
    const inputs = up.match(/<input type="file"[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(3);
    expect(inputs.every(isDisabled)).toBe(true);
  });

  it("SCR-05 추출 확인: 첫 약을 보여 주고, 확인 필요 필드가 있는 약은 확인 버튼이 꺼져 있다", () => {
    const out = html(<ReviewScreen documentType="prescription" rows={buildFieldRows(fakeExtract("prescription")).rows} />);
    expect(out).toContain(ko.demo.review.itemOf(1, 3));
    expect(out).toContain("암로디핀베실산염정 5mg");
    // 첫 약은 확인 필요 필드가 없어 "이 약 확인"이 켜져 있다
    expect(isDisabled(attrsOf(out, "button", ko.demo.review.confirmItem))).toBe(false);
    expect(isDisabled(attrsOf(out, "button", ko.demo.review.prev))).toBe(true);
    expect(out).toContain(ko.demo.review.unconfirmedNote);
  });

  it("SCR-06·07 타임라인·기록 상세: 진료과 필터와 출처 서류", async () => {
    const ctx = await setup();
    const data = await ctx.repo.listTimeline("p-youngsoo");
    const screen = (filter: TimelineFilter) => {
      const v = buildTimeline(data, filter);
      return html(
        <TimelineScreen selected={ctx.selected} filter={filter} groups={v.groups} departments={v.departments} institutions={v.institutions} total={v.total} />,
      );
    };
    const all = screen(EMPTY_FILTER);
    expect(all).toContain("내과 처방");
    expect(all).toContain("정형외과 처방");
    const filtered = screen({ ...EMPTY_FILTER, dept: "OS" });
    expect(filtered).toContain("정형외과 처방");
    expect(filtered).toContain('data-record-id="rec-rx-ortho"');
    expect(filtered).not.toContain('data-record-id="rec-rx-internal"');
    const detail = await ctx.repo.getRecord("rec-rx-internal");
    const out = html(<RecordDetailScreen detail={detail} />);
    expect(out).toContain("서류 근거");
    expect(out).toContain("암로디핀베실산염정 5mg");
    expect(html(<RecordDetailScreen detail={null} />)).toContain(ko.demo.record.notFound);
  });

  it("SCR-08 요약 카드: 5블록, 출처 라벨, PRD 6.3 고정 문구, 카드에 넣은 것만", async () => {
    const ctx = await setup();
    const card = await ctx.repo.getCard("p-youngsoo", new Date("2026-12-11T03:00:00Z"));
    const out = html(<SummaryCardScreen selected={ctx.selected} today={TODAY} card={card} />);
    for (const b of [ko.demo.card.blockA, ko.demo.card.blockB, ko.demo.card.blockC, ko.demo.card.blockD, ko.demo.card.blockE]) expect(out).toContain(b);
    expect(out).toContain("앱에 등록된 약만 표시됩니다. 처방전 없이 드시는 약은 따로 확인하세요");
    expect(out).toContain("이 카드는 사용자가 확인한 서류 내용과 자가 보고를 정리한 것으로, 의학적 판단을 제공하지 않습니다");
    expect(out).toContain("페니실린");
    expect(out).toContain("머리");
    expect(out).not.toContain("무릎"); // 카드 포함 꺼진 증상
    expect(out).toContain('href="/card/share"');
    expect(out).toContain("73세");
  });

  it("SCR-09 공유 관리: 링크 소지자 경고", async () => {
    const ctx = await setup();
    const out = html(
      <ShareScreen
        selected={ctx.selected}
        meId={ctx.me.id}
        links={[]}
        now={new Date()}
        create={async () => ({ url: null, error: null })}
        revoke={noop}
        unlock={noop}
        ttlOptions={[1, 6, 24]}
        defaultTtl={24}
      />,
    );
    expect(out).toContain(ko.demo.share.bearer);
  });

  // 김지훈이 08:00에 체크한 지 10분 뒤(본인·30분 안이라 취소 버튼이 보임)
  const medsTime = { now: "2026-12-11T08:10:00+09:00", userId: "u-jihun" };

  it("SCR-10·11 복약: 체크·취소 버튼, 보기 전용이면 비활성, 일정 화면", async () => {
    const ctx = await setup();
    const doses = await ctx.repo.listDosesOn("p-youngsoo", TODAY);
    const meds = await ctx.repo.listMedications("p-youngsoo");
    const out = html(
      <MedsScreen {...medsTime} selected={ctx.selected} today={TODAY} doses={doses} medications={meds} notice="복약을 체크했습니다." checkDose={noop} cancelDose={noop} answerRecheck={noop} />,
    );
    expect(out).toContain("복약을 체크했습니다.");
    expect(out).toContain(`>${ko.demo.dose.cancel}</button>`);
    expect(out).toContain(`>${ko.demo.dose.check}</button>`);
    expect(out).toContain('href="/meds/med-amlodipine"');

    const viewOnly = await setup(jieunViewOnly);
    const ro = html(
      <MedsScreen {...medsTime} selected={viewOnly.selected} today={TODAY} doses={doses} medications={meds} notice={null} checkDose={noop} cancelDose={noop} answerRecheck={noop} />,
    );
    expect(ro).toContain(ko.demo.viewOnlyHint);
    expect(isDisabled(attrsOf(ro, "button", ko.demo.dose.check))).toBe(true);
    expect(isDisabled(attrsOf(out, "button", ko.demo.dose.check))).toBe(false);

    const detail = await ctx.repo.getMedication("med-metformin");
    const sched = html(
      <MedScheduleScreen
        detail={detail}
        preview={parseRegimen(detail.medication)}
        stage={scheduleStage(detail.medication, detail.schedules.length, TODAY)}
        planned={[]}
        notice={null}
        setSchedule={noop}
        logPrn={noop}

        stop={noop}
      />,
    );
    expect(sched).toContain("08:00");
    expect(sched).toContain("19:00");
  });

  it("SCR-12·13 증상 메모·자가 보고", async () => {
    const ctx = await setup();
    const symptoms = await ctx.repo.listSymptoms("p-youngsoo");
    const out = html(<SymptomsScreen selected={ctx.selected} symptoms={symptoms} today={TODAY} notice={null} addSymptom={noop} />);
    expect(out).toContain('name="body_part"');
    expect(out).toContain("오후에 머리가 무겁다고 함");
    const reports = await ctx.repo.listSelfReports("p-youngsoo");
    const sr = html(<SelfReportsScreen selected={ctx.selected} reports={reports} />);
    expect(sr).toContain("알레르기");
    expect(sr).toContain("2019년 고혈압 진단");
  });

  it("SCR-17 가족·권한: 본인과 가족, 권한 표시", async () => {
    const ctx = await setup();
    const members = await ctx.repo.listProfileMembers("p-youngsoo");
    const out = html(
      <FamilyScreen
        selected={ctx.selected}
        members={members}
        userId={ctx.me.id}
        isManager={false}
        invitations={[]}
        consent={{ sensitive: true, overseas_transfer: true }}
        requests={[]}
        notice={null}
        now="2026-12-11T03:00:00Z"
        actions={{
          createInvitation: async () => ({ url: null, error: null }),
          cancelInvitation: noop,
          setPreset: noop,
          revoke: noop,
          grantConsent: noop,
          requestConsent: noop,
          resolveRequest: noop,
        }}
      />,
    );
    expect(out).toContain("김영수 · 본인");
    expect(out).toContain("김지은 · 딸");
    expect(out).toContain("김지훈 · 아들");
  });

  it("SCR-19·21 설정·알림 설정", async () => {
    expect(html(<SettingsScreen />)).toContain(ko.demo.settings.demoData);
    const ctx = await setup();
    const settings = await ctx.repo.getNotificationSettings();
    const out = html(<NotificationsScreen settings={settings} publicKey={null} notice={null} save={noop} />);
    expect(out).toContain(ko.demo.notifications.missed);
    expect(out).toContain(ko.demo.notifications.notConfigured);
    // 가족 프로필은 F-15-R2 기본값(미복용 켬, 복약 꺼짐)으로 보인다
    expect(out).toMatch(/name="missed_dose" checked=""/);
    expect(out).not.toMatch(/name="dose" checked=""/);
  });
});
