"use client";
// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] 브라우저 정규화 확인(PRD 9.2 S-03).
// 가상 샘플마다 실제 업로드 화면과 같은 함수(normalizeFiles·pickTemplate·paintToJpeg)를 돌리고 결과를 서버에 저장한다.
// ?ac18=1이면 표준 처방전 샘플을 가림 화면에서 손대지 않은 그대로 실제 업로드 경로로 보낸다(AC-F01-18).
import { useEffect, useState } from "react";
import { demoUploadTarget } from "@/lib/upload/demo-target";
import { UploadInputError } from "@/lib/upload/limits";
import { normalizeFiles, releasePages, type NormalizedPage } from "@/lib/upload/normalize";
import type { MaskRegion } from "@/lib/upload/regions";
import { paintToJpeg, sendDocument } from "@/lib/upload/send";
import { KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import { initialPages } from "@/components/upload/upload-flow";

type Sample = { file: string; kind: string; pages: number };
type Row = { sample: string; pageNo: number; width: number; height: number; markerRed: boolean; error: string | null; ms: number };

/** 임의 좌표 확인용 칸(정수가 아닌 위치에서도 ±1px로 맞는지). */
const PROBE: MaskRegion = { id: "probe", kind: "manual", x: 333, y: 1111, w: 217, h: 59 };

function markerIsRed(page: NormalizedPage): boolean {
  const [r, g, b] = page.canvas.getContext("2d")!.getImageData(30, 30, 1, 1).data;
  return r > 180 && g < 70 && b < 70;
}

async function post(result: Row & { regions: MaskRegion[] }, jpeg: Blob | null) {
  const form = new FormData();
  form.append("result", JSON.stringify(result));
  if (jpeg) form.append("file", jpeg, "page.jpg");
  await fetch("/api/demo/s03", { method: "POST", body: form });
}

async function runSample(s: Sample): Promise<Row[]> {
  const blob = await (await fetch(`/api/demo/samples/${encodeURIComponent(s.file)}`)).blob();
  const file = new File([blob], s.file);
  const started = performance.now();
  let pages: NormalizedPage[] = [];
  try {
    pages = await normalizeFiles([file]);
  } catch (e) {
    const row: Row = {
      sample: s.file,
      pageNo: 0,
      width: 0,
      height: 0,
      markerRed: false,
      error: e instanceof UploadInputError ? e.code : String(e),
      ms: Math.round(performance.now() - started),
    };
    await post({ ...row, regions: [] }, null);
    return [row];
  }
  const ms = Math.round(performance.now() - started);
  const rows: Row[] = [];
  for (const [i, page] of pages.entries()) {
    const regions = [...templateRegions(KR_PRESCRIPTION_V1, page.width, page.height), PROBE];
    const jpeg = await paintToJpeg(page, regions);
    const row: Row = { sample: s.file, pageNo: i + 1, width: page.width, height: page.height, markerRed: markerIsRed(page), error: null, ms };
    await post({ ...row, regions: regions.map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h }) as MaskRegion) }, jpeg);
    rows.push(row);
  }
  releasePages(pages);
  return rows;
}

async function runAc18(profileId: string): Promise<string> {
  const blob = await (await fetch("/api/demo/samples/rx-template.jpg")).blob();
  const pages = await normalizeFiles([new File([blob], "rx-template.jpg", { type: "image/jpeg" })]);
  try {
    // 가림 화면에서 아무것도 바꾸지 않은 상태 = 템플릿 미리 선택 그대로
    return await sendDocument(demoUploadTarget, { profileId, documentType: "prescription", pages: initialPages(pages, "prescription") });
  } finally {
    releasePages(pages);
  }
}

/** 개발 모드(StrictMode)에서 effect가 두 번 돌아도 한 번만 실행한다. */
let started = false;

export function S03Harness({ profileId, ac18 }: { profileId: string; ac18: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState("실행 중…");

  useEffect(() => {
    if (started) return;
    started = true;
    (async () => {
      try {
        const samples = (await (await fetch("/api/demo/samples")).json()) as Sample[];
        if (samples.length === 0) throw new Error("샘플이 없습니다. npm run samples를 먼저 실행하세요.");
        for (const s of samples) {
          const r = await runSample(s);
          setRows((prev) => [...prev, ...r]);
        }
        let note = "";
        if (ac18) note = ` · AC-F01-18 업로드 문서 ${await runAc18(profileId)}`;
        setStatus(`완료${note}`);
      } catch (e) {
        setStatus(`오류: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        document.title = "S03-DONE";
      }
    })();
  }, [profileId, ac18]);

  return (
    <main className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">S-03 브라우저 정규화 확인</h1>
      <p id="s03-status" role="status">
        {status}
      </p>
      <table className="text-left">
        <thead>
          <tr>
            <th>샘플</th>
            <th>쪽</th>
            <th>크기</th>
            <th>바로 섬</th>
            <th>오류</th>
            <th>ms</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.sample}-${r.pageNo}`} data-row={r.sample}>
              <td>{r.sample}</td>
              <td>{r.pageNo}</td>
              <td>
                {r.width}×{r.height}
              </td>
              <td>{r.markerRed ? "예" : "아니오"}</td>
              <td>{r.error ?? ""}</td>
              <td>{r.ms}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
