// [MVP 전용 — 0b B-0에서 삭제] 업로드 1단계: documents insert(status = uploaded, F-01-R13 ①).
import { NextResponse } from "next/server";
import { z } from "zod";
import { dataErrorResponse, demoRepository, jsonError } from "@/lib/demo/api";

const bodySchema = z
  .object({
    profileId: z.string().min(1).max(100),
    documentType: z.enum([
      "medical_receipt",
      "itemized_bill",
      "prescription",
      "pharmacy_receipt",
      "diagnosis_certificate",
      "other",
    ]),
  })
  .strict();

export async function POST(request: Request) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid", "요청 형식이 올바르지 않습니다.");
  try {
    const doc = await repo.createUploadDocument(parsed.data.profileId, parsed.data.documentType);
    return NextResponse.json({ documentId: doc.id, status: doc.status }, { status: 201 });
  } catch (e) {
    return dataErrorResponse(e);
  }
}
