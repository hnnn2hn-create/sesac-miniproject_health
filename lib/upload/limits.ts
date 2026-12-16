// 업로드 입력 제한과 파일 형식 판별(PRD F-01-R1). 브라우저와 서버(시연 업로드 경로·검증 스크립트)가 같이 쓴다.
// 형식은 확장자가 아니라 파일 앞부분 바이트로 판단한다(iOS는 HEIC를 JPEG로 바꿔 주기도 하고, 확장자는 위장할 수 있다).

/** 파일당 20MB(F-01-R1, documents 버킷 file_size_limit과 같은 값). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** 서류당 10페이지(F-01-R1). */
export const MAX_PAGES = 10;
/** 정규화 이미지의 긴 변 최대 픽셀. 좌표 기준은 이 크기로 줄인 이미지다(F-01-R3). */
export const MAX_LONG_EDGE = 2400;
/** 정규화 JPEG 품질. */
export const JPEG_QUALITY = 0.9;
/**
 * 직접 가리기 확인 필수(사용자 결정 2026-12-16). true인 동안 모든 페이지에서 "가린 곳이 식별자를 모두 덮었다"를
 * 확인해야 보낼 수 있고, 서버(시연 저장소 enqueueMaskCheck)도 확인 없는 페이지를 거부한다.
 * 실촬영 식별자 영역 100개(D-12b) 누락 0건이 나오면 false로 바꾼다. 실제 DB는 private.mask_confirm_required()를
 * 새 마이그레이션에서 false로 바꾼다(supabase/migrations/20261226120000_mask_confirm.sql 머리말).
 */
export const MASK_CONFIRM_REQUIRED = true;

export type InputKind = "jpeg" | "png" | "pdf" | "heic";

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

/** HEIF 계열 중 HEVC 이미지일 수 있는 브랜드. mif1·msf1은 AVIF일 수도 있어 변환 실패 시 안내한다. */
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/** 파일 앞 16바이트 이상으로 형식을 판별한다. 모르는 형식이면 null. */
export function sniffKind(head: Uint8Array): InputKind | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  if (head.length >= 8 && ascii(head, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (head.length >= 5 && ascii(head, 0, 5) === "%PDF-") return "pdf";
  if (head.length >= 12 && ascii(head, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(head, 8, 12))) return "heic";
  return null;
}

/**
 * JPEG에 APP1 세그먼트(EXIF·XMP 메타데이터)가 있는지. 기기에서 다시 만든 JPEG에는 없어야 한다(F-01-R2b).
 * 스캔 시작(SOS) 전까지의 마커만 본다. JPEG가 아니면 false.
 */
export function hasApp1Segment(bytes: Uint8Array): boolean {
  if (sniffKind(bytes) !== "jpeg") return false;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return false;
    const marker = bytes[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return false;
    if (marker === 0xe1) return true;
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    i += 2 + length;
  }
  return false;
}

/** 긴 변이 MAX_LONG_EDGE를 넘으면 비율을 지켜 줄인 크기(정수 픽셀). */
export function fitSize(width: number, height: number, maxLongEdge = MAX_LONG_EDGE): { width: number; height: number } {
  const scale = Math.min(1, maxLongEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type UploadErrorCode = "too_large" | "too_many_pages" | "unsupported" | "convert_failed" | "empty";

export class UploadInputError extends Error {
  constructor(readonly code: UploadErrorCode) {
    super(code);
    this.name = "UploadInputError";
  }
}

/** documents 버킷 경로 {profile_id}/{document_id}/{page}.jpg(PRD 8.5). 저장소·워커가 같이 쓴다. */
export function documentObjectPath(profileId: string, documentId: string, pageNo: number): string {
  return `${profileId}/${documentId}/${pageNo}.jpg`;
}
