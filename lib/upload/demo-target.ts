// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 업로드 대상: /api/demo/uploads Route Handler(내 컴퓨터 폴더에 저장).
import type { UploadStatus } from "@/lib/data/types";
import type { UploadTarget } from "./send";

export class UploadSendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "UploadSendError";
  }
}

type ErrorBody = { error?: { message?: unknown } };

async function ok<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & ErrorBody) | null;
  if (!res.ok) {
    const message = typeof body?.error?.message === "string" ? body.error.message : `요청 실패(${res.status})`;
    throw new UploadSendError(res.status, message);
  }
  return body as T;
}

export const demoUploadTarget: UploadTarget = {
  async createDocument(profileId, documentType) {
    const res = await fetch("/api/demo/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, documentType }),
    });
    return (await ok<{ documentId: string }>(res)).documentId;
  },
  async putPage(documentId, pageNo, jpeg, meta) {
    const form = new FormData();
    form.append("file", jpeg, `${pageNo}.jpg`);
    form.append("meta", JSON.stringify(meta));
    await ok(await fetch(`/api/demo/uploads/${encodeURIComponent(documentId)}/pages/${pageNo}`, { method: "PUT", body: form }));
  },
  async enqueueMaskCheck(documentId, pageCount) {
    await ok(
      await fetch(`/api/demo/uploads/${encodeURIComponent(documentId)}/enqueue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pageCount }),
      }),
    );
  },
  async getStatus(documentId) {
    return ok<UploadStatus>(await fetch(`/api/demo/uploads/${encodeURIComponent(documentId)}`, { cache: "no-store" }));
  },
};
