// 브라우저 정규화(PRD F-01-R1·R3): 모든 입력을 EXIF 회전을 적용한 canvas로 바꾼다.
// HEIC는 heic-to(LGPL-3.0, 수정 없이 별도 청크로 동적 로드), PDF는 pdfjs-dist로 페이지별 렌더링.
// 원본 파일·이 canvas는 서버로 보내지 않는다(F-01-R2a·R2b). 브라우저에서만 부른다.
import { fitSize, MAX_FILE_BYTES, MAX_LONG_EDGE, MAX_PAGES, sniffKind, UploadInputError } from "./limits";

export type NormalizedPage = { canvas: HTMLCanvasElement; width: number; height: number };

/** pdf.js 작업 파일·글꼴 위치(scripts/copy-pdfjs-assets.mjs가 public/pdfjs로 복사). */
const PDFJS_BASE = "/pdfjs";
/** PDF 페이지를 그릴 때 긴 변 픽셀. */
const PDF_LONG_EDGE = 2000;

function drawToCanvas(source: CanvasImageSource, sourceWidth: number, sourceHeight: number): NormalizedPage {
  const { width, height } = fitSize(sourceWidth, sourceHeight);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new UploadInputError("convert_failed");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return { canvas, width, height };
}

async function fromBitmap(bitmap: ImageBitmap): Promise<NormalizedPage> {
  try {
    return drawToCanvas(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

async function normalizeImage(file: Blob): Promise<NormalizedPage> {
  // imageOrientation "from-image": EXIF 회전을 적용한 방향으로 읽는다(F-01-R3).
  return fromBitmap(await createImageBitmap(file, { imageOrientation: "from-image" }));
}

async function normalizeHeic(file: Blob): Promise<NormalizedPage> {
  const { heicTo } = await import("heic-to");
  return fromBitmap(await heicTo({ blob: file, type: "bitmap" }));
}

async function normalizePdf(file: Blob, pagesSoFar: number): Promise<NormalizedPage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${PDFJS_BASE}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
    wasmUrl: `${PDFJS_BASE}/wasm/`,
  });
  try {
    const doc = await task.promise;
    if (pagesSoFar + doc.numPages > MAX_PAGES) throw new UploadInputError("too_many_pages");
    const pages: NormalizedPage[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(PDF_LONG_EDGE, MAX_LONG_EDGE) / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new UploadInputError("convert_failed");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      pages.push({ canvas, width: canvas.width, height: canvas.height });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** 고른 파일들을 페이지 목록으로 바꾼다. 형식·크기·페이지 수가 맞지 않으면 UploadInputError. */
export async function normalizeFiles(files: readonly File[]): Promise<NormalizedPage[]> {
  if (files.length === 0) throw new UploadInputError("empty");
  const pages: NormalizedPage[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) throw new UploadInputError("too_large");
    const kind = sniffKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (!kind) throw new UploadInputError("unsupported");
    if (kind !== "pdf" && pages.length + 1 > MAX_PAGES) throw new UploadInputError("too_many_pages");
    try {
      if (kind === "pdf") pages.push(...(await normalizePdf(file, pages.length)));
      else if (kind === "heic") pages.push(await normalizeHeic(file));
      else pages.push(await normalizeImage(file));
    } catch (e) {
      if (e instanceof UploadInputError) throw e;
      throw new UploadInputError("convert_failed");
    }
  }
  return pages;
}

/** 화면을 떠날 때 canvas 메모리를 비운다(원본 픽셀을 남기지 않음, F-01-R2b). */
export function releasePages(pages: readonly NormalizedPage[]): void {
  for (const p of pages) {
    p.canvas.width = 0;
    p.canvas.height = 0;
  }
}
