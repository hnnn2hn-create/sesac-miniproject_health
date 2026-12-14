// 서식 템플릿(PRD D-10, F-01-R2a ①): 서식마다 페이지 비율과 가릴 영역을 코드 상수로 둔다.
// 좌표는 페이지 너비·높이에 대한 비율(0~1)이고, 정규화 이미지(F-01-R3) 픽셀로 바꿔 미리 선택한다.
// MVP는 표준 처방전 1종(사용자 결정 2026-12-14). 영역 값은 가상 샘플 서식(scripts/make-samples.ts) 기준이며,
// 실물 서식 측정과 보정은 평가셋 증분(S2-4, NFR-02 표본 300개)에서 한다.
import type { DocumentType } from "@/lib/data/types";
import type { MaskRegion, RegionKind } from "./regions";

export type TemplateArea = { kind: Exclude<RegionKind, "manual">; x: number; y: number; w: number; h: number };

export type MaskTemplate = {
  id: string;
  documentType: DocumentType;
  /** 너비/높이. */
  aspect: number;
  /** 비율 허용 오차(절대값). */
  aspectTolerance: number;
  areas: TemplateArea[];
};

/** 표준 처방전(A4 세로). 주민등록번호 칸(필수, 해제 불가)과 환자 성명 칸(선택, Q-32 결정 전 기본 가림, 8.11). */
export const KR_PRESCRIPTION_V1: MaskTemplate = {
  id: "kr-prescription-v1",
  documentType: "prescription",
  aspect: 210 / 297,
  aspectTolerance: 0.05,
  areas: [
    { kind: "rrn", x: 0.66, y: 0.14, w: 0.285, h: 0.06 },
    { kind: "name", x: 0.185, y: 0.14, w: 0.305, h: 0.06 },
  ],
};

export const MASK_TEMPLATES: readonly MaskTemplate[] = [KR_PRESCRIPTION_V1];

/** 사용자가 고른 서류 유형과 페이지 비율로 템플릿을 고른다. 맞는 것이 없으면 null(E1: 미리 선택 없이 연다). */
export function pickTemplate(documentType: DocumentType, width: number, height: number): MaskTemplate | null {
  const aspect = width / height;
  return (
    MASK_TEMPLATES.find((t) => t.documentType === documentType && Math.abs(t.aspect - aspect) <= t.aspectTolerance) ?? null
  );
}

/** 템플릿 영역을 정규화 이미지 픽셀 좌표로 바꾼다. */
export function templateRegions(template: MaskTemplate, width: number, height: number): MaskRegion[] {
  return template.areas.map((a, i) => ({
    id: `${template.id}-${a.kind}-${i}`,
    kind: a.kind,
    x: Math.round(a.x * width),
    y: Math.round(a.y * height),
    w: Math.round(a.w * width),
    h: Math.round(a.h * height),
  }));
}

export function templateById(id: string): MaskTemplate | null {
  return MASK_TEMPLATES.find((t) => t.id === id) ?? null;
}

/**
 * 보낼 때 선언할 템플릿 id. 주민등록번호 칸을 템플릿 위치 그대로 두었을 때만 선언한다.
 * 사용자가 칸을 옮기거나 크기를 바꿨다면(E1: 서식이 어긋남) 템플릿을 선언하지 않고, 서버는 선언된 영역만 확인한다.
 */
export function declaredTemplateId(templateId: string | null, regions: readonly MaskRegion[], width: number, height: number): string | null {
  const template = templateId ? templateById(templateId) : null;
  if (!template) return null;
  const expected = templateRegions(template, width, height).filter((r) => r.kind === "rrn");
  const same = (a: MaskRegion, b: MaskRegion) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  return expected.every((e) => regions.some((r) => r.kind === "rrn" && same(r, e))) ? template.id : null;
}
