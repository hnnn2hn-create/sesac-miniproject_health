// 칠하기와 보내기(PRD F-01-R2b·R13). 브라우저에서만 부른다.
// 순서: 서류 행 만들기 → 페이지마다 canvas에 검정으로 칠해 JPEG를 새로 만들고(EXIF 없음) 좌표와 함께 올리기 → 가림 확인 요청.
import type { DocumentType, UploadStatus } from "@/lib/data/types";
import { JPEG_QUALITY, UploadInputError } from "./limits";
import type { NormalizedPage } from "./normalize";
import type { PageMeta } from "./page-meta";
import { toStoredRegions, type MaskRegion, type PageMaskState } from "./regions";
import { declaredTemplateId } from "./templates";

/** 칠하는 색(F-01-R2b: 불투명 단색 검정). */
export const MASK_FILL = "#000000";

/** 정규화 이미지를 복사해 가림 영역을 칠하고 JPEG로 다시 인코딩한다. 원본 canvas는 바꾸지 않는다. */
export async function paintToJpeg(page: NormalizedPage, regions: readonly MaskRegion[]): Promise<Blob> {
  const out = document.createElement("canvas");
  out.width = page.width;
  out.height = page.height;
  try {
    const ctx = out.getContext("2d");
    if (!ctx) throw new UploadInputError("convert_failed");
    ctx.drawImage(page.canvas, 0, 0);
    ctx.fillStyle = MASK_FILL;
    for (const r of regions) ctx.fillRect(r.x, r.y, r.w, r.h);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) throw new UploadInputError("convert_failed");
    return blob;
  } finally {
    out.width = 0;
    out.height = 0;
  }
}

/** 업로드 대상. 시연은 lib/upload/demo-target.ts, 이후 Supabase(클라이언트 SDK) 구현을 같은 모양으로 더한다. */
export interface UploadTarget {
  createDocument(profileId: string, documentType: DocumentType): Promise<string>;
  putPage(documentId: string, pageNo: number, jpeg: Blob, meta: PageMeta): Promise<void>;
  enqueueMaskCheck(documentId: string, pageCount: number): Promise<void>;
  /** 가림 확인 결과를 기다릴 때 서류 상태 조회. 없으면 "보냈어요"에서 멈춘다. */
  getStatus?(documentId: string): Promise<UploadStatus>;
}

export type PageToSend = { page: NormalizedPage; mask: PageMaskState; templateId: string | null };

export function pageMeta(p: PageToSend): PageMeta {
  return {
    regions: toStoredRegions(p.mask.regions),
    templateId: declaredTemplateId(p.templateId, p.mask.regions, p.page.width, p.page.height),
    noIdentifierConfirmed: p.mask.regions.length === 0 && p.mask.noIdentifierConfirmed,
    maskConfirmed: p.mask.maskConfirmed,
    width: p.page.width,
    height: p.page.height,
  };
}

export async function sendDocument(
  target: UploadTarget,
  input: { profileId: string; documentType: DocumentType; pages: readonly PageToSend[] },
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  const total = input.pages.length;
  const documentId = await target.createDocument(input.profileId, input.documentType);
  for (const [i, p] of input.pages.entries()) {
    const jpeg = await paintToJpeg(p.page, p.mask.regions);
    await target.putPage(documentId, i + 1, jpeg, pageMeta(p));
    onProgress?.(i + 1, total);
  }
  await target.enqueueMaskCheck(documentId, total);
  return documentId;
}
