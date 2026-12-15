// 마스킹 누락 측정(NFR-02, PRD D-12·D-12b). 식별자 영역 하나마다 기기와 같은 가리기 → 워커 가림 확인(checkPage) → 정답 영역 확인.
// 누락 = 워커 확인을 통과했는데(서버가 쓰는 페이지인데) 정답 영역이 가린 영역에 다 덮이지 않았거나 그 픽셀이 칠해져 있지 않음.
// 워커가 거부한 페이지는 서버가 쓰지 않으므로 누락이 아니라 거부로 따로 센다.
// 합성(D-12): 평가셋 서식 60장 × 변형 5개 = 300개. 변형은 EXIF 회전(기기가 바로 세움), 해상도, 칸 안 글자 위치·크기.
// 정답 bbox는 근사가 아니라 번호를 넣은 그림과 뺀 그림의 픽셀 차이로 잰다.
import sharp from "sharp";
import { boxStats, checkPage, decodeGrey, isPainted, type GreyImage } from "@/lib/worker/mask-check";
import { fitSize } from "@/lib/upload/limits";
import { pickTemplate, templateRegions, KR_PRESCRIPTION_V1 } from "@/lib/upload/templates";
import { createRng, seedOf } from "./random";
import { formSvg, isCovered, paintRegions, type Box, type RrnLayout } from "./render";
import type { PrintedForm } from "./synth";

export type MaskRegionDecl = Box & { kind: "rrn" | "name" | "manual" };

/** 서식 1장당 변형 5개(EXIF 방향 1·3·6·8, 배율). 긴 변은 정규화 한도(2400px)를 넘지 않는다. */
export const MASKING_VARIANTS = [
  { orientation: 1, scale: 1 },
  { orientation: 6, scale: 0.75 },
  { orientation: 3, scale: 1.2 },
  { orientation: 8, scale: 0.6 },
  { orientation: 1, scale: 1.15 },
] as const;

export const MASKING_SEED = 20261215;

/** 칸 안 글자 위치·크기 흔들기(시드 고정): 글자 크기 34~44px, 왼쪽 여백 10~30px, 기준선 칸 높이의 60~74%. */
export function variantLayout(id: string, variant: number, seed = MASKING_SEED): RrnLayout {
  const rng = createRng(seedOf(`${seed}:${id}:${variant}`));
  return { font: 34 + Math.floor(rng() * 11), dx: 10 + Math.floor(rng() * 21), baseline: 0.6 + Math.round(rng() * 14) / 100 };
}

export type RegionResult = {
  id: string;
  source: "synthetic" | "photo";
  tags: string[];
  /** 정답 영역이 가린 영역(선언 영역의 합)에 완전히 덮임. */
  covered: boolean;
  /** 가린 뒤 이미지에서 정답 영역 픽셀이 워커 기준(평균·편차)으로 칠해져 있음. */
  painted: boolean;
  workerOk: boolean;
  workerReason: string | null;
  miss: boolean;
};

/** 기기와 같은 가리기 + 워커 확인 + 정답 영역 확인. 이미지는 기기 정규화 뒤(바로 세운) 좌표 기준. */
export async function measureRegions(input: {
  id: string;
  source: "synthetic" | "photo";
  tags: string[];
  /** 정규화 이미지(EXIF 회전 적용 전 바이트도 됨: paintRegions가 바로 세운다). */
  image: Uint8Array;
  width: number;
  height: number;
  truthBoxes: Box[];
  maskRegions: MaskRegionDecl[];
  templateId: string | null;
}): Promise<RegionResult[]> {
  const masked = await paintRegions(input.image, input.maskRegions);
  const check = await checkPage(
    masked,
    {
      page_no: 1,
      mask_regions: input.maskRegions.map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h })),
      template_id: input.templateId,
      no_identifier_confirmed: false,
      width_px: input.width,
      height_px: input.height,
    },
    1,
  );
  const grey: GreyImage = await decodeGrey(masked);
  return input.truthBoxes.map((box) => {
    const covered = isCovered(box, input.maskRegions);
    const painted = isPainted(boxStats(grey, box, 0));
    return {
      id: input.id,
      source: input.source,
      tags: input.tags,
      covered,
      painted,
      workerOk: check.ok,
      workerReason: check.ok ? null : check.reason,
      miss: check.ok && (!covered || !painted),
    };
  });
}

/** 회색조 두 장의 차이가 나는 픽셀의 bbox(글자 잉크 영역). 차이가 없으면 null. */
export function diffBox(a: GreyImage, b: GreyImage, threshold = 48): Box | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const i = y * a.width + x;
      if (Math.abs(a.data[i] - b.data[i]) > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

async function renderGrey(svg: string, scale: number): Promise<{ jpeg: Buffer; grey: GreyImage }> {
  const raster = sharp(Buffer.from(svg), { density: 72 * scale }).flatten({ background: "#fff" });
  const { data, info } = await raster.clone().greyscale().raw().toBuffer({ resolveWithObject: true });
  const jpeg = await raster.jpeg({ quality: 92 }).toBuffer();
  return { jpeg, grey: { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height } };
}

/** 바로 선 그림을 휴대폰 사진처럼 저장한다: 픽셀은 돌려 두고 EXIF 방향 태그로 바로 보이게. */
async function asCameraFile(upright: Buffer, orientation: number): Promise<Uint8Array> {
  if (orientation === 1) return new Uint8Array(upright);
  const stored = orientation === 6 ? 270 : orientation === 3 ? 180 : 90;
  return new Uint8Array(await sharp(upright).rotate(stored).withMetadata({ orientation }).jpeg({ quality: 92 }).toBuffer());
}

/** 합성 서식 1장의 변형 하나: 주민등록번호 영역 1개를 잰다(기기는 템플릿 미리 선택 그대로, 사용자 조정 없음). */
export async function measureSyntheticVariant(id: string, form: PrintedForm, variant: number): Promise<RegionResult> {
  const { orientation, scale } = MASKING_VARIANTS[variant];
  const layout = variantLayout(id, variant);
  const withRrn = await renderGrey(formSvg(form, layout), scale);
  const without = await renderGrey(formSvg({ ...form, rrn: "" }, layout), scale);
  const truth = diffBox(withRrn.grey, without.grey);
  if (!truth) throw new Error(`${id}: 주민등록번호 글자 영역을 찾지 못했습니다.`);

  const { width, height } = withRrn.grey;
  const fit = fitSize(width, height);
  if (fit.width !== width || fit.height !== height) throw new Error(`${id}: 배율 ${scale}이 정규화 한도를 넘습니다.`);
  const template = pickTemplate("prescription", width, height);
  const maskRegions: MaskRegionDecl[] = template
    ? templateRegions(template, width, height).map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h }))
    : [];
  const [result] = await measureRegions({
    id: `${id}#v${variant}`,
    source: "synthetic",
    tags: [`방향${orientation}`, `배율${scale}`],
    image: await asCameraFile(withRrn.jpeg, orientation),
    width,
    height,
    truthBoxes: [truth],
    maskRegions,
    templateId: template ? template.id : null,
  });
  return result;
}

export type MaskingGroup = { regions: number; misses: number; rejected: number; notCovered: number; notPainted: number };

export function summarizeRegions(results: readonly RegionResult[]): MaskingGroup {
  return {
    regions: results.length,
    misses: results.filter((r) => r.miss).length,
    rejected: results.filter((r) => !r.workerOk).length,
    notCovered: results.filter((r) => !r.covered).length,
    notPainted: results.filter((r) => !r.painted).length,
  };
}

export type MaskingReport = {
  kind: "masking";
  ranAt: string;
  seed: number;
  templateId: string;
  synthetic: MaskingGroup;
  photo: MaskingGroup;
  syntheticByTag: Record<string, MaskingGroup>;
  photoByTag: Record<string, MaskingGroup>;
};

function byTag(results: readonly RegionResult[]): Record<string, MaskingGroup> {
  const tags = [...new Set(results.flatMap((r) => r.tags))].sort();
  return Object.fromEntries(tags.map((t) => [t, summarizeRegions(results.filter((r) => r.tags.includes(t)))]));
}

export function buildMaskingReport(ranAt: string, results: readonly RegionResult[]): MaskingReport {
  const syn = results.filter((r) => r.source === "synthetic");
  const photo = results.filter((r) => r.source === "photo");
  return {
    kind: "masking",
    ranAt,
    seed: MASKING_SEED,
    templateId: KR_PRESCRIPTION_V1.id,
    synthetic: summarizeRegions(syn),
    photo: summarizeRegions(photo),
    syntheticByTag: byTag(syn),
    photoByTag: byTag(photo),
  };
}

function row(name: string, g: MaskingGroup): string {
  return `| ${name} | ${g.regions} | ${g.misses} | ${g.rejected} | ${g.notCovered} | ${g.notPainted} |`;
}

export function maskingMarkdown(r: MaskingReport): string {
  return (
    [
      `# 마스킹 누락 측정 (${r.ranAt})`,
      "",
      `- 템플릿 ${r.templateId}, 시드 ${r.seed}. 누락 = 워커 가림 확인을 통과했는데 정답 영역이 덮이지 않았거나 칠해지지 않음.`,
      "",
      "| 묶음 | 식별자 영역 | 누락 | 워커 거부 | 영역 밖 | 칠 안 됨 |",
      "|------|-------------|------|-----------|---------|----------|",
      row("합성(D-12)", r.synthetic),
      ...Object.entries(r.syntheticByTag).map(([t, g]) => row(`합성: ${t}`, g)),
      row("실촬영(D-12b)", r.photo),
      ...Object.entries(r.photoByTag).map(([t, g]) => row(`실촬영: ${t}`, g)),
    ].join("\n") + "\n"
  );
}
