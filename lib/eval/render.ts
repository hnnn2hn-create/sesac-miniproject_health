// 합성 처방전 서식 그리기와 기기와 같은 가리기(평가 전용). 서식 배치는 scripts/make-samples.ts 가상 샘플과 같다
// (템플릿 KR_PRESCRIPTION_V1의 이름·주민등록번호 칸 안에 값을 쓴다). 주민등록번호 글자 영역을 정답 bbox로 돌려준다(D-12).
import sharp from "sharp";
import { KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import type { MaskRegion } from "@/lib/upload/regions";
import type { PrintedForm } from "./synth";

export const FORM_W = 1414;
export const FORM_H = 2000;

export type Box = { x: number; y: number; w: number; h: number };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const RRN_FONT = 40;

function areaBox(kind: "rrn" | "name"): Box {
  const a = KR_PRESCRIPTION_V1.areas.find((x) => x.kind === kind)!;
  return { x: a.x * FORM_W, y: a.y * FORM_H, w: a.w * FORM_W, h: a.h * FORM_H };
}

/** 주민등록번호 글자가 차지하는 영역(글자 폭 근사: 숫자·하이픈 0.6em, 위아래 여유 포함). */
export function rrnTextBox(rrn: string): Box {
  const area = areaBox("rrn");
  const baseline = area.y + area.h * 0.68;
  return {
    x: Math.floor(area.x + 20),
    y: Math.floor(baseline - RRN_FONT * 0.85),
    w: Math.ceil(rrn.length * RRN_FONT * 0.6),
    h: Math.ceil(RRN_FONT * 1.05),
  };
}

/** 주민등록번호 글자 배치(마스킹 표본 D-12에서 칸 안 위치·크기를 흔들 때). 기본값은 평가셋 서식과 같다. */
export type RrnLayout = { font: number; dx: number; baseline: number };
export const DEFAULT_RRN_LAYOUT: RrnLayout = { font: RRN_FONT, dx: 20, baseline: 0.68 };

export function formSvg(f: PrintedForm, layout: RrnLayout = DEFAULT_RRN_LAYOUT): string {
  const name = areaBox("name");
  const rrn = areaBox("rrn");
  const text = (x: number, y: number, s: string, size = 34, weight = "normal") =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" font-family="Malgun Gothic, sans-serif" fill="#111">${esc(s)}</text>`;
  const rows = f.items
    .map((it, i) => {
      const y = 0.43 * FORM_H + i * 110;
      return (
        text(90, y, `${it.name}   ${it.dose}${it.unit}   ${it.times}회   ${it.days}일`, 30) + text(130, y + 44, `용법: ${it.instructions}`, 28)
      );
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${FORM_W}" height="${FORM_H}">
  <rect width="100%" height="100%" fill="#fff"/>
  <rect x="0" y="0" width="60" height="60" fill="#e00000"/>
  <text x="${FORM_W / 2}" y="${0.07 * FORM_H}" text-anchor="middle" font-size="64" font-weight="bold" font-family="Malgun Gothic, sans-serif" fill="#111">처 방 전</text>
  <rect x="${0.05 * FORM_W}" y="${0.12 * FORM_H}" width="${0.9 * FORM_W}" height="${0.2 * FORM_H}" fill="none" stroke="#111" stroke-width="3"/>
  ${text(0.07 * FORM_W, name.y + name.h * 0.65, "환자 성명")}
  <rect x="${name.x}" y="${name.y}" width="${name.w}" height="${name.h}" fill="none" stroke="#999" stroke-width="2"/>
  ${text(name.x + 20, name.y + name.h * 0.68, f.patient, 40)}
  ${text(0.505 * FORM_W, rrn.y + rrn.h * 0.65, "주민등록번호")}
  <rect x="${rrn.x}" y="${rrn.y}" width="${rrn.w}" height="${rrn.h}" fill="none" stroke="#999" stroke-width="2"/>
  ${text(rrn.x + layout.dx, rrn.y + rrn.h * layout.baseline, f.rrn, layout.font)}
  ${text(0.07 * FORM_W, 0.24 * FORM_H, `의료기관 명칭  ${f.institution}`)}
  ${f.department ? text(0.55 * FORM_W, 0.24 * FORM_H, `진료과  ${f.department}`) : ""}
  ${text(0.07 * FORM_W, 0.275 * FORM_H, `교부 연월일  ${f.issued}`)}
  ${f.diagnosisCode ? text(0.55 * FORM_W, 0.275 * FORM_H, `질병분류기호  ${f.diagnosisCode}`) : ""}
  ${text(0.07 * FORM_W, 0.38 * FORM_H, "처방 의약품의 명칭 · 1회 투약량 · 1일 투여횟수 · 총 투약일수", 30, "bold")}
  ${rows}
  ${text(0.07 * FORM_W, 0.93 * FORM_H, "가상 샘플 · 실제 개인정보 아님 · 평가셋", 28)}
</svg>`;
}

export async function renderForm(f: PrintedForm): Promise<Buffer> {
  return sharp(Buffer.from(formSvg(f))).flatten({ background: "#fff" }).jpeg({ quality: 92 }).toBuffer();
}

/** 기기와 같은 가리기: 영역을 검게 칠하고 EXIF 없는 JPEG(품질 90)로 다시 만든다. */
export async function paintRegions(image: Uint8Array, regions: readonly Box[]): Promise<Uint8Array> {
  const boxes = regions.map((r) => ({
    input: { create: { width: Math.max(1, r.w), height: Math.max(1, r.h), channels: 3 as const, background: "#000" } },
    left: r.x,
    top: r.y,
  }));
  return new Uint8Array(await sharp(image).rotate().composite(boxes).jpeg({ quality: 90 }).toBuffer());
}

/** 표준 처방전 템플릿으로 미리 선택되는 가림 영역(기기와 같음). */
export function templateMaskRegions(width = FORM_W, height = FORM_H): MaskRegion[] {
  return templateRegions(KR_PRESCRIPTION_V1, width, height);
}

/** target이 가린 영역(여러 개의 합)에 완전히 덮이는지. 픽셀 단위로 센다(영역이 작아 충분히 빠름). */
export function isCovered(target: Box, masks: readonly Box[]): boolean {
  for (let y = target.y; y < target.y + target.h; y++)
    for (let x = target.x; x < target.x + target.w; x++)
      if (!masks.some((m) => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h)) return false;
  return true;
}
