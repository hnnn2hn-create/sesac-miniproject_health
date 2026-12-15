// 만든 PDF를 pdf.js로 다시 읽어 확인한다(Node 전용, 테스트에서만 씀. S3-0 스파이크에서 만들어 S3-2 카드 PDF 시험에 씀).
// - 글자 추출: PDF 안 글자 대응표(ToUnicode)가 맞는지
// - 래스터화: 실제로 글리프가 그려지는지(@napi-rs/canvas, pdfjs-dist가 Node에서 쓰는 캔버스)
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

type NodeCanvas = {
  width: number;
  height: number;
  toBuffer(mime: "image/png"): Buffer;
};
type CanvasPair = {
  canvas: NodeCanvas;
  context: { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } };
};

export type PdfPageRaster = { width: number; height: number; png: Buffer; darkPixels: number };

function open(pdf: Buffer) {
  return getDocument({ data: new Uint8Array(pdf), useSystemFonts: false });
}

/** 쪽별로 추출한 글자(공백 제거 전). */
export async function extractPdfText(pdf: Buffer): Promise<string[]> {
  const task = open(pdf);
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(""));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** 쪽별 글자 조각의 가로 위치(pt). 글자가 쪽 밖으로 넘치는지 볼 때 쓴다. */
export async function pdfTextBoxes(pdf: Buffer): Promise<{ pageWidth: number; boxes: { str: string; x: number; width: number }[] }[]> {
  const task = open(pdf);
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const boxes = content.items.flatMap((item) => ("str" in item && item.str.trim() ? [{ str: item.str, x: item.transform[4] as number, width: item.width }] : []));
      pages.push({ pageWidth: page.getViewport({ scale: 1 }).width, boxes });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** 한 쪽을 그림으로 그리고 어두운 픽셀(글자 잉크) 수를 센다. */
export async function rasterizePdfPage(pdf: Buffer, pageNumber: number, scale = 2): Promise<PdfPageRaster> {
  const task = open(pdf);
  try {
    const doc = await task.promise;
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const factory = doc.canvasFactory as { create(w: number, h: number): CanvasPair };
    const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let darkPixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0 && data[i] < 128 && data[i + 1] < 128 && data[i + 2] < 128) darkPixels += 1;
    }
    return { width: canvas.width, height: canvas.height, png: canvas.toBuffer("image/png"), darkPixels };
  } finally {
    await task.destroy();
  }
}
