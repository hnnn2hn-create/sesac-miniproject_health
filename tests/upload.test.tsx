// S1-3 기기에서 가리기와 업로드: 형식 판별, 가림 영역 규칙, 서식 템플릿, 업로드 요청 검사, 메모리 저장소 업로드 순서.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MaskEditor, type MaskEditorProps } from "@/components/upload/mask-editor";
import { initialPages } from "@/components/upload/upload-flow";
import { ko } from "@/lib/copy/ko";
import { createMemoryObjectStore, createMemoryRepository, documentObjectPath } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, NewDocumentPage } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { fitSize, hasApp1Segment, MASK_CONFIRM_REQUIRED, MAX_FILE_BYTES, sniffKind } from "@/lib/upload/limits";
import type { NormalizedPage } from "@/lib/upload/normalize";
import { parsePageUploadForm } from "@/lib/upload/page-meta";
import {
  addManualRegion,
  canSend,
  MIN_REGION_PX,
  moveRegion,
  removeRegion,
  resizeRegion,
  type MaskRegion,
} from "@/lib/upload/regions";
import { pageMeta } from "@/lib/upload/send";
import { KR_PRESCRIPTION_V1, pickTemplate, templateRegions } from "@/lib/upload/templates";

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

const A4 = { width: 1414, height: 2000 };
const rrn: MaskRegion = { id: "r1", kind: "rrn", x: 900, y: 280, w: 440, h: 120 };
const manual: MaskRegion = { id: "m1", kind: "manual", x: 100, y: 1000, w: 300, h: 80 };

describe("S1-3 입력 형식(F-01-R1)", () => {
  it("확장자가 아니라 앞부분 바이트로 JPEG·PNG·PDF·HEIC를 가린다", () => {
    expect(sniffKind(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpeg");
    expect(sniffKind(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a))).toBe("png");
    expect(sniffKind(bytes("%PDF-1.7"))).toBe("pdf");
    expect(sniffKind(bytes(0, 0, 0, 0x18, "ftypheic", 0, 0, 0, 0))).toBe("heic");
    expect(sniffKind(bytes(0, 0, 0, 0x18, "ftypavif", 0, 0, 0, 0))).toBeNull();
    expect(sniffKind(bytes("GIF89a"))).toBeNull();
    expect(sniffKind(bytes("<html>"))).toBeNull();
  });

  it("F-01-R2b 메타데이터(APP1) 판별: EXIF가 있는 JPEG와 다시 만든 JPEG", async () => {
    const base = sharp({ create: { width: 32, height: 32, channels: 3, background: "#fff" } });
    const withExif = new Uint8Array(await base.clone().jpeg().withMetadata({ orientation: 6 }).toBuffer());
    const clean = new Uint8Array(await base.clone().jpeg().toBuffer());
    expect(hasApp1Segment(withExif)).toBe(true);
    expect(hasApp1Segment(clean)).toBe(false);
    expect(hasApp1Segment(bytes("%PDF-1.7"))).toBe(false);
  });

  it("F-01-R3 긴 변을 2400px로 줄이고 비율을 지킨다", () => {
    expect(fitSize(4800, 3600)).toEqual({ width: 2400, height: 1800 });
    expect(fitSize(1000, 700)).toEqual({ width: 1000, height: 700 });
  });
});

describe("S1-3 가림 영역 규칙(F-01-R2a, E1)", () => {
  it("AC-F01-19 주민등록번호 영역은 지울 수 없고 위치·크기만 바뀐다", () => {
    expect(removeRegion([rrn, manual], "r1")).toEqual([rrn, manual]);
    expect(removeRegion([rrn, manual], "m1")).toEqual([rrn]);
    const moved = moveRegion(rrn, -50, 30, A4.width, A4.height);
    expect([moved.x, moved.y, moved.w, moved.h]).toEqual([850, 310, 440, 120]);
    const bigger = resizeRegion(rrn, 40, 20, A4.width, A4.height);
    expect([bigger.w, bigger.h]).toEqual([480, 140]);
  });

  it("영역은 이미지 밖으로 나가지 않고 최소 크기 아래로 줄지 않는다", () => {
    const edge = moveRegion(rrn, 5000, -5000, A4.width, A4.height);
    expect([edge.x, edge.y]).toEqual([A4.width - rrn.w, 0]);
    const tiny = resizeRegion(rrn, -10000, -10000, A4.width, A4.height);
    expect([tiny.w, tiny.h]).toEqual([MIN_REGION_PX, MIN_REGION_PX]);
  });

  it("AC-F01-19·E1 가린 곳 0개이고 '번호 없음' 확인도 없으면 보낼 수 없다(유형과 상관없이)", () => {
    expect(canSend([])).toBe(false);
    // 이 규칙만 보려고 가린 곳 확인은 해 둔 상태로 둔다(확인 필수는 아래 MASK-CONFIRM 묶음).
    const c = { maskConfirmed: true };
    expect(canSend([{ regions: [], noIdentifierConfirmed: false, ...c }])).toBe(false);
    expect(canSend([{ regions: [], noIdentifierConfirmed: true, ...c }])).toBe(true);
    expect(canSend([{ regions: [rrn], noIdentifierConfirmed: false, ...c }, { regions: [], noIdentifierConfirmed: false, ...c }])).toBe(false);
    const added = addManualRegion([], A4.width, A4.height, "m2");
    expect(added).toHaveLength(1);
    expect(canSend([{ regions: added, noIdentifierConfirmed: false, ...c }])).toBe(true);
  });
});

describe("MASK-CONFIRM 직접 가리기 확인 필수(사용자 결정 2026-12-16, F-01-R2a ③, NFR-02 D-12b, Q-23)", () => {
  const confirmed = { regions: [rrn], noIdentifierConfirmed: false, maskConfirmed: true };
  const unconfirmed = { ...confirmed, maskConfirmed: false };

  it("MASK-CONFIRM D-12b 통과 전에는 스위치가 켜져 있다", () => {
    expect(MASK_CONFIRM_REQUIRED).toBe(true);
  });

  it("MASK-CONFIRM 템플릿이 미리 가려도 확인 전에는 보낼 수 없다", () => {
    const page = { canvas: {} as HTMLCanvasElement, ...A4 } satisfies NormalizedPage;
    const [rx] = initialPages([page], "prescription");
    expect(rx.mask.regions).toHaveLength(2);
    expect(rx.mask.maskConfirmed).toBe(false);
    expect(canSend([rx.mask])).toBe(false);
    expect(canSend([{ ...rx.mask, maskConfirmed: true }])).toBe(true);
  });

  it("MASK-CONFIRM 여러 쪽이면 모든 쪽을 확인해야 보낼 수 있다", () => {
    expect(canSend([confirmed, unconfirmed])).toBe(false);
    expect(canSend([unconfirmed, confirmed])).toBe(false);
    expect(canSend([confirmed, confirmed])).toBe(true);
  });

  it("MASK-CONFIRM '번호 없음' 확인만으로는 보낼 수 없다(둘 다 필요)", () => {
    expect(canSend([{ regions: [], noIdentifierConfirmed: true, maskConfirmed: false }])).toBe(false);
    expect(canSend([{ regions: [], noIdentifierConfirmed: true, maskConfirmed: true }])).toBe(true);
  });

  it("MASK-CONFIRM 스위치를 끄면(D-12b 통과 뒤) 확인 없이 기존 규칙만 본다", () => {
    expect(canSend([unconfirmed], false)).toBe(true);
    expect(canSend([{ regions: [], noIdentifierConfirmed: false, maskConfirmed: false }], false)).toBe(false);
  });

  it("MASK-CONFIRM 확인 여부는 페이지 좌표와 함께 서버로 간다", () => {
    const page = { canvas: {} as HTMLCanvasElement, ...A4 } satisfies NormalizedPage;
    const [rx] = initialPages([page], "prescription");
    expect(pageMeta(rx).maskConfirmed).toBe(false);
    expect(pageMeta({ ...rx, mask: { ...rx.mask, maskConfirmed: true } }).maskConfirmed).toBe(true);
  });
});

describe("S1-3 서식 템플릿(D-10, F-01-R2a ①)", () => {
  it("처방전 + A4 세로 비율이면 표준 처방전 템플릿, 아니면 없음(E1)", () => {
    expect(pickTemplate("prescription", A4.width, A4.height)?.id).toBe("kr-prescription-v1");
    expect(pickTemplate("prescription", 2000, 1414)).toBeNull();
    expect(pickTemplate("pharmacy_receipt", A4.width, A4.height)).toBeNull();
  });

  it("템플릿 영역은 주민등록번호(필수)와 이름을 정규화 이미지 픽셀로 미리 선택한다", () => {
    const regions = templateRegions(KR_PRESCRIPTION_V1, A4.width, A4.height);
    expect(regions.map((r) => r.kind)).toEqual(["rrn", "name"]);
    expect(regions[0]).toMatchObject({ x: Math.round(0.66 * A4.width), y: 280, w: Math.round(0.285 * A4.width), h: 120 });
  });

  it("initialPages: 처방전은 미리 선택, 그 밖의 유형은 영역 0개로 시작해 '번호 없음' 확인이 필요하다", () => {
    const page = { canvas: {} as HTMLCanvasElement, ...A4 } satisfies NormalizedPage;
    const [rx] = initialPages([page], "prescription");
    expect(rx.templateId).toBe("kr-prescription-v1");
    expect(rx.mask.regions).toHaveLength(2);
    const [receipt] = initialPages([page], "pharmacy_receipt");
    expect(receipt.templateId).toBeNull();
    expect(canSend([receipt.mask])).toBe(false);
    expect(pageMeta(receipt)).toEqual({ regions: [], templateId: null, noIdentifierConfirmed: false, maskConfirmed: false, ...A4 });
  });
});

describe("S1-3 가림 화면(SCR-04) 렌더링", () => {
  const base: MaskEditorProps = {
    pageNo: 1,
    pageCount: 1,
    ...A4,
    mask: { regions: [rrn, manual], noIdentifierConfirmed: false, maskConfirmed: false },
    templateFound: true,
    selectedId: null,
    preview: null,
    onSelect: () => {},
    onMove: () => {},
    onResize: () => {},
    onRemove: () => {},
    onAdd: () => {},
    onConfirmNoNumber: () => {},
    confirmRequired: true,
    onConfirmMask: () => {},
  };
  const html = (p: Partial<MaskEditorProps>) => renderToStaticMarkup(<MaskEditor {...base} {...p} />);

  it("AC-F01-19 주민등록번호 칸을 골라도 지우기 버튼이 없다(옮기기·크기만)", () => {
    const out = html({ selectedId: "r1" });
    expect(out).toContain(ko.demo.mask.selected(ko.demo.mask.regionLabels.rrn));
    expect(out).toContain(ko.demo.mask.bigger);
    expect(out).not.toContain(ko.demo.mask.remove);
  });

  it("직접 더한 칸은 지울 수 있다", () => {
    expect(html({ selectedId: "m1" })).toContain(ko.demo.mask.remove);
  });

  it("E1 서식을 못 찾고 영역이 0개면 안내와 '번호 없음' 확인을 보여 준다", () => {
    const out = html({ templateFound: false, mask: { regions: [], noIdentifierConfirmed: false, maskConfirmed: false } });
    expect(out).toContain(ko.demo.mask.noTemplate);
    expect(out).toContain(ko.demo.mask.noNumber);
    expect(html({})).not.toContain(ko.demo.mask.noNumber);
  });

  it("칸 위치는 이미지 비율(%)로 그린다", () => {
    expect(html({})).toContain(`left:${(rrn.x / A4.width) * 100}%`);
  });

  it("MASK-CONFIRM 쪽마다 가린 곳 확인 칸을 보이고, 직접 가리기 버튼은 그대로 있다", () => {
    const out = html({});
    expect(out).toContain(ko.demo.mask.confirmCovered);
    expect(ko.demo.mask.confirmCovered).toBe("가린 곳이 주민번호·이름 등을 모두 덮었는지 확인했어요");
    expect(out).toContain('name="mask_confirmed"');
    expect(out).not.toMatch(/name="mask_confirmed"[^>]*checked/);
    expect(html({ mask: { regions: [rrn], noIdentifierConfirmed: false, maskConfirmed: true } })).toMatch(
      /name="mask_confirmed"[^>]*checked/,
    );
    expect(out).toContain(ko.demo.mask.addArea);
    expect(html({ confirmRequired: false })).not.toContain(ko.demo.mask.confirmCovered);
  });
});

describe("S1-3 페이지 업로드 요청 검사(AC-F01-18 서버 쪽)", () => {
  const meta = { regions: [{ kind: "rrn", x: 1, y: 2, w: 3, h: 4 }], templateId: "kr-prescription-v1", noIdentifierConfirmed: false, maskConfirmed: true, width: 10, height: 10 };
  const form = (fields: [string, string | Blob][]) => {
    const f = new FormData();
    for (const [k, v] of fields) f.append(k, v);
    return f;
  };
  const jpeg = new Blob([bytes(0xff, 0xd8, 0xff)], { type: "image/jpeg" });

  it("칠한 이미지 1장(file)과 좌표(meta)만 받는다", () => {
    const ok = parsePageUploadForm(form([["file", jpeg], ["meta", JSON.stringify(meta)]]));
    expect(ok.ok && ok.fieldNames).toEqual(["file", "meta"]);
    expect(parsePageUploadForm(form([["file", jpeg], ["meta", JSON.stringify(meta)], ["original", jpeg]])).ok).toBe(false);
    expect(parsePageUploadForm(form([["file", jpeg], ["file", jpeg], ["meta", JSON.stringify(meta)]])).ok).toBe(false);
  });

  it("좌표에 다른 값이 섞이거나 이미지 밖이면 거부", () => {
    expect(parsePageUploadForm(form([["file", jpeg], ["meta", JSON.stringify({ ...meta, note: "x" })]])).ok).toBe(false);
    const outside = { ...meta, regions: [{ kind: "rrn", x: 8, y: 0, w: 5, h: 1 }] };
    expect(parsePageUploadForm(form([["file", jpeg], ["meta", JSON.stringify(outside)]])).ok).toBe(false);
  });

  it("MASK-CONFIRM 확인 여부(maskConfirmed)가 빠진 좌표는 거부", () => {
    const { maskConfirmed: _omit, ...withoutConfirm } = meta;
    void _omit;
    expect(parsePageUploadForm(form([["file", jpeg], ["meta", JSON.stringify(withoutConfirm)]])).ok).toBe(false);
  });
});

// ── 메모리 저장소의 업로드 순서(F-01-R13, 8.5 Storage 정책과 같은 규칙) ──

const NOW = () => new Date("2026-12-14T03:00:00Z");

function storeWith(mutate: (s: SeedInput) => void = () => {}): DemoStore {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  mutate(seed);
  const r = buildStore(seed, "2026-12-14");
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.store;
}

async function expectCode(p: Promise<unknown>, code: DataAccessError["code"]) {
  await expect(p).rejects.toBeInstanceOf(DataAccessError);
  await expect(p).rejects.toMatchObject({ code });
}

const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, "JFIF", 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9);
const pageInput = (page_no: number, over: Partial<NewDocumentPage> = {}): NewDocumentPage => ({
  page_no,
  mask_regions: [{ kind: "rrn", x: 1, y: 1, w: 10, h: 10 }],
  template_id: "kr-prescription-v1",
  no_identifier_confirmed: false,
  mask_confirmed_at: "2000-01-01T00:00:00Z",
  sha256: "0".repeat(64),
  width_px: 100,
  height_px: 141,
  ...over,
});

describe("S1-3 메모리 저장소 업로드(F-01-R13)", () => {
  it("서류 행 → 페이지 이미지·좌표 → 가림 확인 요청 순서로 verifying이 되고 페이지마다 작업 1건", async () => {
    const store = storeWith();
    const objects = createMemoryObjectStore();
    const repo = createMemoryRepository(store, { now: NOW, objects });
    const doc = await repo.createUploadDocument("p-youngsoo", "prescription");
    expect(doc).toMatchObject({ status: "uploaded", uploaded_by: "u-jieun", document_type_source: "user" });
    await repo.putDocumentPage(doc.id, pageInput(1), JPEG);
    await repo.putDocumentPage(doc.id, pageInput(2, { mask_regions: [], no_identifier_confirmed: true }), JPEG);
    expect([...objects.objects.keys()]).toEqual([
      documentObjectPath("p-youngsoo", doc.id, 1),
      documentObjectPath("p-youngsoo", doc.id, 2),
    ]);
    const sent = await repo.enqueueMaskCheck(doc.id, 2);
    expect(sent.status).toBe("verifying");
    expect(store.jobs?.map((j) => [j.kind, j.page_no, j.status])).toEqual([
      ["mask_check", 1, "queued"],
      ["mask_check", 2, "queued"],
    ]);
    await expectCode(repo.putDocumentPage(doc.id, pageInput(3), JPEG), "invalid");
    await expectCode(repo.enqueueMaskCheck(doc.id, 2), "invalid");
  });

  it("E1 가린 곳 0개 페이지에 '번호 없음' 확인이 없으면, 또 페이지가 빠지면 보내기 거부", async () => {
    const repo = createMemoryRepository(storeWith(), { now: NOW });
    const doc = await repo.createUploadDocument("p-jieun", "other");
    await repo.putDocumentPage(doc.id, pageInput(1, { mask_regions: [] }), JPEG);
    await expectCode(repo.enqueueMaskCheck(doc.id, 1), "invalid");
    await expectCode(repo.enqueueMaskCheck(doc.id, 2), "invalid");
  });

  it("MASK-CONFIRM 확인 시각·확인한 사람은 서버가 적고, 확인 없는 쪽이 하나라도 있으면 보내기 거부", async () => {
    const store = storeWith();
    const repo = createMemoryRepository(store, { now: NOW });
    const doc = await repo.createUploadDocument("p-jieun", "prescription");
    const p1 = await repo.putDocumentPage(doc.id, pageInput(1), JPEG);
    expect(p1.mask_confirmed_at).toBe(NOW().toISOString());
    expect(p1.mask_confirmed_by).toBe("u-jieun");
    const p2 = await repo.putDocumentPage(doc.id, pageInput(2, { mask_confirmed_at: null }), JPEG);
    expect([p2.mask_confirmed_at, p2.mask_confirmed_by]).toEqual([null, null]);
    await expectCode(repo.enqueueMaskCheck(doc.id, 2), "invalid");
    expect(store.documents.find((d) => d.id === doc.id)?.status).toBe("uploaded");
    expect(store.jobs ?? []).toEqual([]);
  });

  it("버킷 제한: JPEG가 아니거나 20MB를 넘으면, 11쪽이면 거부", async () => {
    const repo = createMemoryRepository(storeWith(), { now: NOW });
    const doc = await repo.createUploadDocument("p-jieun", "prescription");
    await expectCode(repo.putDocumentPage(doc.id, pageInput(1), bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a)), "invalid");
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    await expectCode(repo.putDocumentPage(doc.id, pageInput(1), big), "invalid");
    await expectCode(repo.putDocumentPage(doc.id, pageInput(11), JPEG), "forbidden");
    await repo.putDocumentPage(doc.id, pageInput(1), JPEG);
    await expectCode(repo.putDocumentPage(doc.id, pageInput(1), JPEG), "invalid");
  });

  it("보기 전용 가족은 서류를 만들 수 없고, 다른 사람이 올리는 서류에는 이어서 올릴 수 없다", async () => {
    const store = storeWith((s) => {
      s.family[0].preset = "view";
      s.dose_checks = s.dose_checks.filter((c) => c.checked_by !== "jieun");
      s.self_reports = s.self_reports.filter((r) => r.reported_by !== "jieun");
    });
    const asJieun = createMemoryRepository(store, { now: NOW });
    await expectCode(asJieun.createUploadDocument("p-youngsoo", "prescription"), "forbidden");
    const asJihun = createMemoryRepository({ ...store, current_user_id: "u-jihun" }, { now: NOW });
    const doc = await asJihun.createUploadDocument("p-youngsoo", "prescription");
    const asJieunAgain = createMemoryRepository(store, { now: NOW });
    await expectCode(asJieunAgain.putDocumentPage(doc.id, pageInput(1), JPEG), "forbidden");
  });

  it("8.5 can_view_page: 가림 확인 전·숨김 페이지·볼 수 없는 사람에게는 null", async () => {
    const store = storeWith();
    const objects = createMemoryObjectStore();
    const repo = createMemoryRepository(store, { now: NOW, objects });
    const doc = await repo.createUploadDocument("p-jieun", "prescription");
    const page = await repo.putDocumentPage(doc.id, pageInput(1), JPEG);
    await repo.enqueueMaskCheck(doc.id, 1);
    expect(await repo.canViewPage(page.id)).toBeNull();
    page.masked_at = NOW().toISOString(); // 워커 가림 확인 통과(S1-4)
    expect(await repo.canViewPage(page.id)).toBe(page.storage_path);
    const asJihun = createMemoryRepository({ ...store, current_user_id: "u-jihun" }, { now: NOW, objects });
    expect(await asJihun.canViewPage(page.id)).toBeNull();
    page.hidden_at = NOW().toISOString();
    expect(await repo.canViewPage(page.id)).toBeNull();
  });
});
