// 워커 파일 검사(F-01-R1 ②)와 가림 확인(F-01-R2c ①). 픽셀은 sharp로 디코딩하고 영역별 평균·표준편차를 잰다. 서버는 클라이언트를 믿지 않는다:
// 앱을 거치지 않고 올린 파일도 여기서 다시 본다. 결과에는 코드만 남긴다(값·좌표·본문 없음, NFR-07).
import sharp from "sharp";
import { z } from "zod";
import { hasApp1Segment, MAX_FILE_BYTES, MAX_LONG_EDGE, MAX_PAGES, sniffKind } from "@/lib/upload/limits";
import { templateById, templateRegions } from "@/lib/upload/templates";

/**
 * "검게 칠했다"의 기준(F-01-R2c ①). 영역 안 회색조 밝기(0~255)의 평균·표준편차가 둘 다 기준 이하여야 한다.
 * 기기는 #000으로 칠한 뒤 JPEG 품질 0.9로 다시 인코딩하므로 칠한 칸은 평균·편차가 거의 0이다.
 * 가장자리는 JPEG 압축 번짐이 있어 안쪽으로 INSET_PX만큼 줄여서 본다.
 * 값은 가상 샘플로 잰 결과에서 정했다(docs/verification/S1-4.md, scripts/verify-s04.ts).
 */
export const MASK_PIXEL_RULE = { maxMean: 24, maxStdev: 12, insetPx: 2 } as const;

export type FailureCode = "file_check_failed" | "mask_check_failed";

/** 거부 이유(로그·테스트용 코드). */
export type RejectReason =
  | "too_large"
  | "not_jpeg"
  | "decode_failed"
  | "size_mismatch"
  | "image_too_big"
  | "too_many_pages"
  | "exif_present"
  | "no_region"
  | "bad_region"
  | "unknown_template"
  | "not_painted";

export type CheckResult = { ok: true } | { ok: false; code: FailureCode; reason: RejectReason };

/** 워커가 DB에서 읽은 페이지 행(값 없음). mask_regions는 직접 업로드로 아무 값이나 들어올 수 있어 다시 검사한다. */
export type PageForCheck = {
  page_no: number;
  mask_regions: unknown;
  template_id: string | null;
  no_identifier_confirmed: boolean;
  width_px: number | null;
  height_px: number | null;
};

const regionsSchema = z
  .array(
    z
      .object({
        kind: z.enum(["rrn", "name", "manual"]),
        x: z.number().int().min(0),
        y: z.number().int().min(0),
        w: z.number().int().min(1),
        h: z.number().int().min(1),
      })
      .strict(),
  )
  .max(50);

type Box = { x: number; y: number; w: number; h: number };

const reject = (code: FailureCode, reason: RejectReason): CheckResult => ({ ok: false, code, reason });

/** 회색조로 한 번 디코딩한 페이지(1채널, 0~255). */
export type GreyImage = { data: Uint8Array; width: number; height: number };

export async function decodeGrey(bytes: Uint8Array): Promise<GreyImage> {
  const { data, info } = await sharp(bytes, { failOn: "error" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 1) throw new Error("decode_failed");
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
}

/**
 * 영역 안 밝기 평균·표준편차. sharp의 stats()는 extract()를 반영하지 않고 이미지 전체를 재므로(0.35.6에서 확인)
 * 페이지를 한 번 디코딩한 픽셀에서 직접 계산한다.
 */
export function boxStats(img: GreyImage, box: Box, insetPx: number = MASK_PIXEL_RULE.insetPx) {
  const inset = Math.max(0, Math.min(insetPx, Math.floor((box.w - 1) / 2), Math.floor((box.h - 1) / 2)));
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (let y = box.y + inset; y < box.y + box.h - inset; y += 1) {
    const row = y * img.width;
    for (let x = box.x + inset; x < box.x + box.w - inset; x += 1) {
      const v = img.data[row + x];
      sum += v;
      squares += v * v;
      n += 1;
    }
  }
  const mean = sum / n;
  return { mean, stdev: Math.sqrt(Math.max(0, squares / n - mean * mean)) };
}

/** 검증 스크립트·테스트용: JPEG 바이트에서 바로 영역 통계. */
export async function regionStats(bytes: Uint8Array, box: Box, insetPx: number = MASK_PIXEL_RULE.insetPx) {
  return boxStats(await decodeGrey(bytes), box, insetPx);
}

export function isPainted(stats: { mean: number; stdev: number }): boolean {
  return stats.mean <= MASK_PIXEL_RULE.maxMean && stats.stdev <= MASK_PIXEL_RULE.maxStdev;
}

/**
 * 페이지 1장 검사. 순서: ① 파일 검사(크기·매직바이트·이미지 크기·페이지 수) ② EXIF(APP1) 거부
 * ③ 가림 영역도 "번호 없음" 확인도 없으면 거부 ④ 선언 영역 전부 + 선언 템플릿의 주민등록번호 영역이 칠해졌는지.
 */
export async function checkPage(bytes: Uint8Array, page: PageForCheck, pageCount: number): Promise<CheckResult> {
  if (pageCount > MAX_PAGES || page.page_no > MAX_PAGES) return reject("file_check_failed", "too_many_pages");
  if (bytes.byteLength > MAX_FILE_BYTES) return reject("file_check_failed", "too_large");
  if (sniffKind(bytes.subarray(0, 16)) !== "jpeg") return reject("file_check_failed", "not_jpeg");

  let width: number;
  let height: number;
  try {
    const meta = await sharp(bytes, { failOn: "error" }).metadata();
    if (meta.format !== "jpeg" || !meta.width || !meta.height) return reject("file_check_failed", "decode_failed");
    width = meta.width;
    height = meta.height;
  } catch {
    return reject("file_check_failed", "decode_failed");
  }
  if (Math.max(width, height) > MAX_LONG_EDGE) return reject("file_check_failed", "image_too_big");
  if (width !== page.width_px || height !== page.height_px) return reject("file_check_failed", "size_mismatch");

  if (hasApp1Segment(bytes)) return reject("mask_check_failed", "exif_present");

  const parsed = regionsSchema.safeParse(page.mask_regions);
  if (!parsed.success) return reject("mask_check_failed", "bad_region");
  const boxes: Box[] = parsed.data.map(({ x, y, w, h }) => ({ x, y, w, h }));
  if (boxes.some((b) => b.x + b.w > width || b.y + b.h > height)) return reject("mask_check_failed", "bad_region");

  if (page.template_id !== null) {
    const template = templateById(page.template_id);
    if (!template) return reject("mask_check_failed", "unknown_template");
    for (const r of templateRegions(template, width, height)) {
      if (r.kind === "rrn") boxes.push({ x: r.x, y: r.y, w: r.w, h: r.h });
    }
  }
  if (boxes.length === 0 && !page.no_identifier_confirmed) return reject("mask_check_failed", "no_region");

  let img: GreyImage;
  try {
    img = await decodeGrey(bytes);
  } catch {
    return reject("file_check_failed", "decode_failed");
  }
  if (img.width !== width || img.height !== height) return reject("file_check_failed", "decode_failed");
  for (const box of boxes) {
    if (!isPainted(boxStats(img, box))) return reject("mask_check_failed", "not_painted");
  }
  return { ok: true };
}
