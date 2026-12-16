// S1-4 워커: 파일 검사·가림 확인(F-01-R1 ②, F-01-R2c ①), AC-F01-9·11·12, 선점·재시도·정리(8.2, E3, 9장), 공유 비밀(S-01).
// 시연 저장소(메모리) + 워커 시연 저장소로 업로드부터 판정까지 끝까지 돌린다. DB 함수 쪽은 supabase/tests/09_jobs_worker.test.sql.
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { checkStateOf } from "@/components/upload/upload-flow";
import { createMemoryObjectStore, createMemoryRepository } from "@/lib/data/memory";
import { DataAccessError } from "@/lib/data/repository";
import type { DemoStore, StoredRegion } from "@/lib/data/types";
import { buildStore, type SeedInput } from "@/lib/demo/seed";
import { documentObjectPath, hasApp1Segment, MAX_FILE_BYTES } from "@/lib/upload/limits";
import { declaredTemplateId, KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import { createDemoWorkerBackend } from "@/lib/worker/demo-backend";
import { handleWorkerRequest, verifyWorkerSecret } from "@/lib/worker/http";
import { checkPage, isPainted, MASK_PIXEL_RULE, regionStats } from "@/lib/worker/mask-check";
import { runWorker, type WorkerBackend } from "@/lib/worker/run";

// ── 가상 처방전 이미지(A4 비율) ──
const W = 707;
const H = 1000;
type Box = { x: number; y: number; w: number; h: number };
const [TPL_RRN, TPL_NAME] = templateRegions(KR_PRESCRIPTION_V1, W, H);
const box = (r: Box): Box => ({ x: r.x, y: r.y, w: r.w, h: r.h });

/** 흰 바탕에 글자처럼 보이는 어두운 획을 번호·이름 칸과 본문에 그린다. */
function formPixels(): Buffer {
  const px = Buffer.alloc(W * H * 3, 255);
  const ink = (b: Box) => {
    for (let y = b.y + 8; y < b.y + b.h - 8; y += 1) {
      for (let x = b.x + 6; x < b.x + b.w - 6; x += 1) {
        if ((x - b.x) % 14 < 4 || (y - b.y) % 22 < 3) px.fill(30, (y * W + x) * 3, (y * W + x) * 3 + 3);
      }
    }
  };
  ink(box(TPL_RRN));
  ink(box(TPL_NAME));
  ink({ x: 60, y: 400, w: 580, h: 300 });
  return px;
}

async function makeJpeg(paint: Box[], options: { exif?: boolean } = {}): Promise<Uint8Array> {
  const px = formPixels();
  for (const b of paint) {
    for (let y = b.y; y < b.y + b.h; y += 1) px.fill(0, (y * W + b.x) * 3, (y * W + b.x + b.w) * 3);
  }
  let img = sharp(px, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90 });
  if (options.exif) img = img.withExif({ IFD0: { ImageDescription: "camera" } });
  return new Uint8Array(await img.toBuffer());
}

const rrnRegion: StoredRegion = { kind: "rrn", ...box(TPL_RRN) };
const nameRegion: StoredRegion = { kind: "name", ...box(TPL_NAME) };

// ── 저장소와 시계 ──
function storeFromSeed(): DemoStore {
  const seed: SeedInput = JSON.parse(readFileSync("seed/demo.json", "utf8"));
  const r = buildStore(seed, "2026-12-14");
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.store;
}

function setup() {
  const clock = { t: new Date("2026-12-15T03:00:00Z").getTime() };
  const now = () => new Date(clock.t);
  const store = storeFromSeed();
  const objects = createMemoryObjectStore();
  const repo = createMemoryRepository(store, { now, objects });
  const backend = createDemoWorkerBackend({ load: () => store, save: () => undefined, objects, now });
  return { clock, store, objects, repo, backend };
}
type Env = ReturnType<typeof setup>;

type PageSpec = { jpeg: Uint8Array; regions?: StoredRegion[]; template?: string | null; noNumber?: boolean };

async function upload(env: Env, pages: PageSpec[]): Promise<string> {
  const doc = await env.repo.createUploadDocument("p-youngsoo", "prescription");
  for (const [i, p] of pages.entries()) {
    await env.repo.putDocumentPage(
      doc.id,
      {
        page_no: i + 1,
        mask_regions: p.regions ?? [rrnRegion, nameRegion],
        template_id: p.template === undefined ? KR_PRESCRIPTION_V1.id : p.template,
        no_identifier_confirmed: p.noNumber ?? false,
        mask_confirmed_at: "2026-12-16T00:00:00Z",
        sha256: "0".repeat(64),
        width_px: W,
        height_px: H,
      },
      p.jpeg,
    );
  }
  await env.repo.enqueueMaskCheck(doc.id, pages.length);
  return doc.id;
}

const painted = () => makeJpeg([box(TPL_RRN), box(TPL_NAME)]);
const docOf = (env: Env, id: string) => env.store.documents.find((d) => d.id === id);
const jobsOf = (env: Env, id: string) => (env.store.jobs ?? []).filter((j) => j.document_id === id);
const objectsOf = (env: Env, id: string) => [...env.objects.objects.keys()].filter((k) => k.includes(`/${id}/`));

/** 거부되면: failed(사유), 객체 0, 추출 작업 0, 서명 URL 0(can_view_page null). */
async function expectRejected(env: Env, id: string, code: "mask_check_failed" | "file_check_failed") {
  expect(docOf(env, id)).toMatchObject({ status: "failed", failure_code: code });
  expect(objectsOf(env, id)).toEqual([]);
  expect(jobsOf(env, id).filter((j) => j.kind === "extract")).toEqual([]);
  const pages = (env.store.document_pages ?? []).filter((p) => p.document_id === id);
  for (const p of pages) expect(await env.repo.canViewPage(p.id)).toBeNull();
}

describe("S1-4 픽셀 기준(F-01-R2c ①)", () => {
  it("칠한 칸은 기준 이하, 칠하지 않은 번호 칸과 빈 종이는 다르다", async () => {
    const stats = await regionStats(await painted(), box(TPL_RRN));
    expect(isPainted(stats)).toBe(true);
    const raw = await regionStats(await makeJpeg([]), box(TPL_RRN));
    expect(isPainted(raw)).toBe(false);
    const blank = await regionStats(await makeJpeg([]), { x: 20, y: 900, w: 200, h: 60 });
    expect(blank.mean).toBeGreaterThan(MASK_PIXEL_RULE.maxMean);
    expect(isPainted(blank)).toBe(false);
  });
});

describe("S1-4 가림 확인 통과와 추출 작업(AC-F01-11)", () => {
  it("모든 쪽이 통과한 뒤에만 extracting과 서류 단위 추출 작업 1건", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }, { jpeg: await painted() }]);
    expect(jobsOf(env, id).map((j) => j.kind)).toEqual(["mask_check", "mask_check"]);

    const first = await runWorker(env.backend, { maxJobs: 1 });
    expect(first.map((l) => l.outcome)).toEqual(["passed"]);
    expect(docOf(env, id)?.status).toBe("verifying");
    expect(jobsOf(env, id).filter((j) => j.kind === "extract")).toEqual([]);

    await runWorker(env.backend);
    expect(docOf(env, id)).toMatchObject({ status: "extracting", identifier_masked: true });
    expect(jobsOf(env, id).filter((j) => j.kind === "extract")).toHaveLength(1);
    const pages = (env.store.document_pages ?? []).filter((p) => p.document_id === id);
    expect(pages.every((p) => p.masked_at !== null)).toBe(true);
    expect(await env.repo.canViewPage(pages[0].id)).toBe(documentObjectPath("p-youngsoo", id, 1));
    expect(await env.repo.getUploadStatus(id)).toEqual({ status: "extracting", failure_code: null });
  });

  it("가린 곳 없이 '번호 없음'을 확인한 쪽은 통과", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await makeJpeg([]), regions: [], template: null, noNumber: true }]);
    await runWorker(env.backend);
    expect(docOf(env, id)?.status).toBe("extracting");
  });
});

describe("S1-4 AC-F01-12 앱을 거치지 않은 업로드 거부", () => {
  it("템플릿 서식인데 주민등록번호 칸을 칠하지 않으면 거부", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await makeJpeg([box(TPL_NAME)]) }]);
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["rejected:not_painted"]);
    await expectRejected(env, id, "mask_check_failed");
  });

  it("선언 영역만 다른 곳에 칠해도 선언한 템플릿의 번호 칸을 확인해 거부", async () => {
    const env = setup();
    const elsewhere: StoredRegion = { kind: "rrn", x: 20, y: 900, w: 200, h: 60 };
    const id = await upload(env, [{ jpeg: await makeJpeg([box(elsewhere)]), regions: [elsewhere] }]);
    await runWorker(env.backend);
    await expectRejected(env, id, "mask_check_failed");
  });

  it("가린 곳도 '번호 없음' 확인도 없는 쪽은 유형과 상관없이 거부(앱 검사 우회)", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted(), noNumber: true, regions: [], template: null }]);
    // 업로드 뒤 행을 직접 바꾼 경우(클라이언트 SDK로 행을 조작)
    const row = (env.store.document_pages ?? []).find((p) => p.document_id === id);
    if (row) row.no_identifier_confirmed = false;
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["rejected:no_region"]);
    await expectRejected(env, id, "mask_check_failed");
  });

  it("2쪽 중 1쪽이 거부되면 서류 전체 failed, 남은 쪽 작업은 건너뛰고 객체 0", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await makeJpeg([]) }, { jpeg: await painted() }]);
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["rejected:not_painted"]);
    expect(jobsOf(env, id).map((j) => [j.page_no, j.status, j.last_error_code])).toEqual([
      [1, "failed", "mask_check_failed"],
      [2, "done", "document_failed"],
    ]);
    await expectRejected(env, id, "mask_check_failed");
  });
});

describe("S1-4 AC-F01-9 위장 파일 대표 5종", () => {
  /** 버킷 제한은 Content-Type 헤더만 보므로, 바이트가 다른 파일이 들어온 경우를 저장된 객체를 바꿔 흉내 낸다. */
  async function bypassBucket(bytes: Uint8Array) {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }]);
    env.objects.objects.set(documentObjectPath("p-youngsoo", id, 1), bytes);
    const logs = await runWorker(env.backend);
    return { env, id, outcome: logs[0]?.outcome };
  }

  const png = async () => new Uint8Array(await sharp({ create: { width: W, height: H, channels: 3, background: "#000" } }).png().toBuffer());
  const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");

  it("① 확장자 위장(.jpg 이름의 PNG): 버킷 단계 거부 + 통과해도 워커가 거부", async () => {
    const env = setup();
    const doc = await env.repo.createUploadDocument("p-youngsoo", "prescription");
    const put = env.repo.putDocumentPage(
      doc.id,
      { page_no: 1, mask_regions: [rrnRegion], template_id: null, no_identifier_confirmed: false, sha256: "0".repeat(64), width_px: W, height_px: H },
      await png(),
    );
    await expect(put).rejects.toBeInstanceOf(DataAccessError);
    const r = await bypassBucket(await png());
    expect(r.outcome).toBe("rejected:not_jpeg");
    await expectRejected(r.env, r.id, "file_check_failed");
  });

  it("② 용량 상한 초과(20MB 초과): 버킷 단계 거부 + 워커 거부", async () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff, 0xe0]);
    const env = setup();
    const doc = await env.repo.createUploadDocument("p-youngsoo", "prescription");
    await expect(
      env.repo.putDocumentPage(
        doc.id,
        { page_no: 1, mask_regions: [rrnRegion], template_id: null, no_identifier_confirmed: false, sha256: "0".repeat(64), width_px: W, height_px: H },
        big,
      ),
    ).rejects.toBeInstanceOf(DataAccessError);
    const r = await bypassBucket(big);
    expect(r.outcome).toBe("rejected:too_large");
    await expectRejected(r.env, r.id, "file_check_failed");
  });

  it("③ JPEG가 아닌 매직바이트(HTML·스크립트): 워커 거부", async () => {
    const r = await bypassBucket(html);
    expect(r.outcome).toBe("rejected:not_jpeg");
    await expectRejected(r.env, r.id, "file_check_failed");
  });

  it("④ 11페이지 이상: 업로드 경로·enqueue가 거부하고, 워커도 페이지 수를 다시 검사", async () => {
    const env = setup();
    const doc = await env.repo.createUploadDocument("p-youngsoo", "prescription");
    await expect(
      env.repo.putDocumentPage(
        doc.id,
        { page_no: 11, mask_regions: [rrnRegion], template_id: null, no_identifier_confirmed: false, sha256: "0".repeat(64), width_px: W, height_px: H },
        await painted(),
      ),
    ).rejects.toBeInstanceOf(DataAccessError);
    await expect(env.repo.enqueueMaskCheck(doc.id, 11)).rejects.toBeInstanceOf(DataAccessError);
    const page = { page_no: 1, mask_regions: [rrnRegion, nameRegion], template_id: KR_PRESCRIPTION_V1.id, no_identifier_confirmed: false, width_px: W, height_px: H };
    expect(await checkPage(await painted(), page, 11)).toEqual({ ok: false, code: "file_check_failed", reason: "too_many_pages" });
    expect(await checkPage(await painted(), page, 10)).toEqual({ ok: true });
  });

  it("⑤ EXIF가 남은 JPEG: 칠했어도 워커가 거부(AC-F01-12)", async () => {
    const withExif = await makeJpeg([box(TPL_RRN), box(TPL_NAME)], { exif: true });
    expect(hasApp1Segment(withExif)).toBe(true);
    const env = setup();
    const id = await upload(env, [{ jpeg: withExif }]);
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["rejected:exif_present"]);
    await expectRejected(env, id, "mask_check_failed");
  });

  it("선언한 크기와 실제 이미지 크기가 다르면 파일 검사 거부", async () => {
    const small = new Uint8Array(await sharp({ create: { width: 100, height: 141, channels: 3, background: "#000" } }).jpeg().toBuffer());
    const r = await bypassBucket(small);
    expect(r.outcome).toBe("rejected:size_mismatch");
    await expectRejected(r.env, r.id, "file_check_failed");
  });
});

describe("S1-4 선점·재시도·정리(8.2, E3, 9장)", () => {
  it("같은 작업을 워커 둘이 동시에 돌려도 작업마다 처리 1회(S-01)", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }, { jpeg: await painted() }, { jpeg: await painted() }]);
    const [a, b] = await Promise.all([runWorker(env.backend), runWorker(env.backend)]);
    const ids = [...a, ...b].map((l) => l.jobId);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(jobsOf(env, id).filter((j) => j.kind === "extract")).toHaveLength(1);
  });

  it("읽기 오류는 1회 재시도하고, 두 번째도 실패하면 서류 failed·객체 삭제", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }]);
    const flaky: WorkerBackend = { ...env.backend, readObject: async () => Promise.reject(new Error("network")) };
    expect((await runWorker(flaky)).map((l) => l.outcome)).toEqual(["retry"]);
    expect(jobsOf(env, id)[0]).toMatchObject({ status: "queued", attempts: 1, last_error_code: "worker_error" });
    expect(await runWorker(flaky)).toEqual([]); // 30초 뒤에야 다시 집는다
    env.clock.t += 31_000;
    expect((await runWorker(flaky)).map((l) => l.outcome)).toEqual(["failed"]);
    await expectRejected(env, id, "mask_check_failed");
  });

  it("재시도에서 성공하면 통과", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }]);
    let calls = 0;
    const once: WorkerBackend = {
      ...env.backend,
      readObject: async (path) => (++calls === 1 ? Promise.reject(new Error("network")) : env.backend.readObject(path)),
    };
    await runWorker(once);
    env.clock.t += 31_000;
    expect((await runWorker(once)).map((l) => l.outcome)).toEqual(["passed"]);
    expect(docOf(env, id)?.status).toBe("extracting");
  });

  it("죽은 작업(locked_until 5분 지남)은 다시 집는다", async () => {
    const env = setup();
    const id = await upload(env, [{ jpeg: await painted() }]);
    await env.backend.claimJobs(1, ["mask_check"]); // 집은 뒤 워커가 죽음
    expect(await runWorker(env.backend)).toEqual([]);
    env.clock.t += 5 * 60_000 + 1;
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["passed"]);
    expect(jobsOf(env, id)[0].attempts).toBe(2);
  });

  it("purge_stale_upload: 24시간 넘게 uploaded인 서류만 객체 먼저, 그다음 행 삭제", async () => {
    const env = setup();
    const page = { page_no: 1, mask_regions: [rrnRegion], template_id: null, no_identifier_confirmed: false, sha256: "0".repeat(64), width_px: W, height_px: H };
    const old = await env.repo.createUploadDocument("p-youngsoo", "prescription");
    await env.repo.putDocumentPage(old.id, page, await painted());
    env.clock.t += 23 * 3600_000;
    const recent = await env.repo.createUploadDocument("p-youngsoo", "prescription");
    await env.repo.putDocumentPage(recent.id, page, await painted());
    env.clock.t += 2 * 3600_000;
    (env.store.jobs ??= []).push({
      id: "job-purge",
      kind: "purge_stale_upload",
      document_id: null,
      page_no: null,
      status: "queued",
      created_at: new Date(env.clock.t).toISOString(),
    });
    const logs = await runWorker(env.backend);
    expect(logs.map((l) => l.outcome)).toEqual(["purged"]);
    expect(docOf(env, old.id)).toBeUndefined();
    expect(objectsOf(env, old.id)).toEqual([]);
    expect((env.store.document_pages ?? []).some((p) => p.document_id === old.id)).toBe(false);
    expect(docOf(env, recent.id)?.status).toBe("uploaded");
    expect(objectsOf(env, recent.id)).toHaveLength(1);
  });
});

describe("S1-4 /api/internal/jobs 공유 비밀(S-01)", () => {
  const SECRET = "s".repeat(40);
  const req = (auth?: string) =>
    new Request("http://localhost/api/internal/jobs", { method: "POST", headers: auth ? { authorization: auth } : {} });

  it("비밀이 없거나 틀리거나 서버 비밀이 짧으면 401이고 작업을 건드리지 않는다", async () => {
    let built = 0;
    const deps = (secret: string | undefined) => ({
      secret,
      backend: () => {
        built += 1;
        return setup().backend;
      },
    });
    expect((await handleWorkerRequest(req(), deps(SECRET))).status).toBe(401);
    expect((await handleWorkerRequest(req("Bearer wrong"), deps(SECRET))).status).toBe(401);
    expect((await handleWorkerRequest(req(SECRET), deps(SECRET))).status).toBe(401);
    expect((await handleWorkerRequest(req("Bearer short"), deps("short"))).status).toBe(401);
    expect((await handleWorkerRequest(req(`Bearer ${SECRET}`), deps(undefined))).status).toBe(401);
    expect(built).toBe(0);
    expect(verifyWorkerSecret(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("맞는 비밀이면 작업을 처리하고 결과 코드만 돌려준다", async () => {
    const env = setup();
    await upload(env, [{ jpeg: await painted() }]);
    const res = await handleWorkerRequest(req(`Bearer ${SECRET}`), { secret: SECRET, backend: () => env.backend });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ processed: 1, jobs: [{ kind: "mask_check", outcome: "passed" }] });
    expect(JSON.stringify(body)).not.toMatch(/p-youngsoo|storage|\.jpg/);
  });
});

describe("S1-4 화면 쪽 규칙", () => {
  it("상태 → 확인 결과", () => {
    expect(checkStateOf("verifying")).toBe("checking");
    expect(checkStateOf("extracting")).toBe("passed");
    expect(checkStateOf("failed")).toBe("failed");
  });

  it("주민등록번호 칸을 템플릿 위치 그대로 두었을 때만 템플릿을 선언", () => {
    const rrn = { id: "r", ...rrnRegion };
    expect(declaredTemplateId(KR_PRESCRIPTION_V1.id, [rrn], W, H)).toBe(KR_PRESCRIPTION_V1.id);
    expect(declaredTemplateId(KR_PRESCRIPTION_V1.id, [{ ...rrn, x: rrn.x + 5 }], W, H)).toBeNull();
    expect(declaredTemplateId(null, [rrn], W, H)).toBeNull();
  });
});
