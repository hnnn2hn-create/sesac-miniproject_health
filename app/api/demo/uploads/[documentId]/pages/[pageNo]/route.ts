// [MVP 전용 — 0b B-0에서 삭제] 업로드 2단계: 칠한 JPEG 1장과 좌표(F-01-R13 ②).
// 이후 Supabase에서는 클라이언트 SDK가 documents 버킷에 직접 올리고 document_pages를 insert한다.
// 요청 필드는 file(칠한 JPEG)과 meta(좌표 등)만 받는다. 받은 필드 이름·크기·해시만 기록한다(값 없음, AC-F01-18 확인용).
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { dataErrorResponse, demoRepository, jsonError } from "@/lib/demo/api";
import { parsePageUploadForm } from "@/lib/upload/page-meta";

const UPLOAD_LOG = join(process.cwd(), ".data", "upload-log.jsonl");

export async function PUT(request: Request, ctx: { params: Promise<{ documentId: string; pageNo: string }> }) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const { documentId, pageNo } = await ctx.params;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, "invalid", "요청 형식이 올바르지 않습니다.");
  }
  const parsed = parsePageUploadForm(form);
  if (!parsed.ok) return jsonError(400, "invalid", parsed.reason);
  const { file, meta, fieldNames } = parsed;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  mkdirSync(join(process.cwd(), ".data"), { recursive: true });
  appendFileSync(
    UPLOAD_LOG,
    `${JSON.stringify({
      at: new Date().toISOString(),
      documentId,
      pageNo: Number(pageNo),
      fields: fieldNames.map((n) => {
        const v = form.get(n);
        return { name: n, type: v instanceof Blob ? v.type : "text", bytes: v instanceof Blob ? v.size : String(v).length };
      }),
      sha256,
    })}\n`,
  );

  try {
    const page = await repo.putDocumentPage(
      documentId,
      {
        page_no: Number(pageNo),
        mask_regions: meta.regions,
        template_id: meta.templateId,
        no_identifier_confirmed: meta.noIdentifierConfirmed,
        // 확인했다는 신호만 넘긴다. 시각·확인한 사람은 저장소가 직접 적는다(DB 트리거와 같음).
        mask_confirmed_at: meta.maskConfirmed ? new Date().toISOString() : null,
        sha256,
        width_px: meta.width,
        height_px: meta.height,
      },
      bytes,
    );
    return NextResponse.json({ pageId: page.id, storagePath: page.storage_path }, { status: 201 });
  } catch (e) {
    return dataErrorResponse(e);
  }
}
