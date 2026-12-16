// 페이지 업로드에 함께 보내는 값(좌표·템플릿·"번호 없음" 확인·크기). 값(건강정보)은 없다.
// 브라우저가 만들고 서버(시연 업로드 경로)가 다시 검사한다.
import { z } from "zod";
import { MAX_LONG_EDGE } from "./limits";

const px = z.number().int().min(0).max(MAX_LONG_EDGE);

export const pageMetaSchema = z
  .object({
    regions: z
      .array(z.object({ kind: z.enum(["rrn", "name", "manual"]), x: px, y: px, w: px.min(1), h: px.min(1) }).strict())
      .max(50),
    templateId: z.string().min(1).max(64).nullable(),
    noIdentifierConfirmed: z.boolean(),
    /** 가린 곳 확인(MASK_CONFIRM_REQUIRED). 서버는 이 값으로 시각·확인한 사람을 직접 기록한다. */
    maskConfirmed: z.boolean(),
    width: px.min(1),
    height: px.min(1),
  })
  .strict()
  .refine((m) => m.regions.every((r) => r.x + r.w <= m.width && r.y + r.h <= m.height), {
    message: "가림 영역이 이미지 밖에 있습니다.",
  });

export type PageMeta = z.infer<typeof pageMetaSchema>;

/** 페이지 업로드 요청에 허용하는 필드 이름. 원본 파일을 담을 자리는 없다(AC-F01-18). */
export const PAGE_UPLOAD_FIELDS = ["file", "meta"] as const;

/**
 * 페이지 업로드 요청 검사: 필드는 file(JPEG Blob 1개)과 meta(JSON 문자열)뿐이어야 한다.
 * 통과하면 파일과 검증한 meta, 아니면 거부 사유.
 */
export function parsePageUploadForm(
  form: FormData,
): { ok: true; file: Blob; meta: PageMeta; fieldNames: string[] } | { ok: false; reason: string } {
  const fieldNames = [...new Set(form.keys())];
  const allowed: readonly string[] = PAGE_UPLOAD_FIELDS;
  if (fieldNames.some((n) => !allowed.includes(n)) || form.getAll("file").length !== 1 || form.getAll("meta").length !== 1) {
    return { ok: false, reason: "칠한 이미지 1장과 좌표만 보낼 수 있습니다." };
  }
  const file = form.get("file");
  const metaRaw = form.get("meta");
  if (!(file instanceof Blob) || typeof metaRaw !== "string") return { ok: false, reason: "요청 형식이 올바르지 않습니다." };
  let json: unknown;
  try {
    json = JSON.parse(metaRaw);
  } catch {
    return { ok: false, reason: "좌표 형식이 올바르지 않습니다." };
  }
  const meta = pageMetaSchema.safeParse(json);
  if (!meta.success) return { ok: false, reason: "좌표 형식이 올바르지 않습니다." };
  return { ok: true, file, meta: meta.data, fieldNames };
}
