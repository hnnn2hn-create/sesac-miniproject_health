// 가림 영역 편집 규칙(PRD F-01-R2a, F-01-R11, E1, AC-F01-19). 순수 함수라 화면과 테스트가 같이 쓴다.
// 좌표는 정규화 이미지(F-01-R3) 픽셀 기준 정수다.
import { MASK_CONFIRM_REQUIRED } from "./limits";

/** rrn: 주민등록번호(필수, 지울 수 없음), name: 환자 이름(선택, 기본 가림), manual: 사용자가 직접 더한 영역. */
export type RegionKind = "rrn" | "name" | "manual";

export type MaskRegion = { id: string; kind: RegionKind; x: number; y: number; w: number; h: number };

export type PageMaskState = {
  regions: MaskRegion[];
  /** "이 페이지에는 주민등록번호가 없습니다" 확인. 영역이 0개일 때만 의미가 있다(E1). */
  noIdentifierConfirmed: boolean;
  /** "가린 곳이 주민번호·이름 등을 모두 덮었는지 확인했어요"(MASK_CONFIRM_REQUIRED). 영역을 바꾸면 다시 확인한다. */
  maskConfirmed: boolean;
};

/** 이 크기보다 작게 줄일 수 없다(픽셀). */
export const MIN_REGION_PX = 12;

/** 필수 대상은 지울 수 없고 위치·크기만 바꾼다(F-01-R2a, AC-F01-19). */
export function isLocked(region: MaskRegion): boolean {
  return region.kind === "rrn";
}

export function removeRegion(regions: MaskRegion[], id: string): MaskRegion[] {
  return regions.filter((r) => r.id !== id || isLocked(r));
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** 이미지 밖으로 나가지 않게 옮긴다. */
export function moveRegion(region: MaskRegion, dx: number, dy: number, width: number, height: number): MaskRegion {
  return {
    ...region,
    x: Math.round(clamp(region.x + dx, 0, width - region.w)),
    y: Math.round(clamp(region.y + dy, 0, height - region.h)),
  };
}

/** 가운데를 기준으로 크기를 바꾼다. 최소 크기와 이미지 경계를 지킨다. */
export function resizeRegion(region: MaskRegion, dw: number, dh: number, width: number, height: number): MaskRegion {
  const w = Math.round(clamp(region.w + dw, MIN_REGION_PX, width));
  const h = Math.round(clamp(region.h + dh, MIN_REGION_PX, height));
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  return {
    ...region,
    w,
    h,
    x: Math.round(clamp(cx - w / 2, 0, width - w)),
    y: Math.round(clamp(cy - h / 2, 0, height - h)),
  };
}

/** 가운데에 새 영역(너비 40%, 높이 8%)을 더한다. */
export function addManualRegion(regions: MaskRegion[], width: number, height: number, id: string): MaskRegion[] {
  const w = Math.max(MIN_REGION_PX, Math.round(width * 0.4));
  const h = Math.max(MIN_REGION_PX, Math.round(height * 0.08));
  return [...regions, { id, kind: "manual", x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h }];
}

/**
 * 영역이 1개 이상이거나 "번호 없음"을 확인한 페이지만 보낼 수 있다(E1, 서류 유형과 상관없이).
 * 확인 필수 동안(MASK_CONFIRM_REQUIRED)은 가린 곳 확인도 있어야 한다.
 */
export function pageReady(page: PageMaskState, confirmRequired: boolean = MASK_CONFIRM_REQUIRED): boolean {
  return (page.regions.length > 0 || page.noIdentifierConfirmed) && (!confirmRequired || page.maskConfirmed);
}

export function canSend(pages: PageMaskState[], confirmRequired: boolean = MASK_CONFIRM_REQUIRED): boolean {
  return pages.length > 0 && pages.every((p) => pageReady(p, confirmRequired));
}

/** document_pages.mask_regions에 기록하는 값(좌표와 종류만, 값 없음). */
export function toStoredRegions(regions: MaskRegion[]): { kind: RegionKind; x: number; y: number; w: number; h: number }[] {
  return regions.map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h }));
}
