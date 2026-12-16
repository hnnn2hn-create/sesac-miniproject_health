import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { checkStateOf } from "@/components/upload/upload-flow";
import { supabaseUploadTarget } from "@/lib/upload/supabase-target";

const events: Array<{ method: string; path: string; body?: unknown }> = [];
const client = createClient("http://127.0.0.1:54321", "local-test-key", {
  auth: { persistSession: false },
  global: { fetch: async (input, init) => {
    const path = new URL(String(input)).pathname;
    const method = init?.method ?? "GET";
    events.push({ method, path, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
    if (path.endsWith("/documents") && method === "POST") return Response.json({ id: "test-doc" });
    if (path.endsWith("/documents")) return Response.json({ profile_id: "test-profile" });
    if (path.endsWith("/document_pages") || path.endsWith("/enqueue_mask_check")) return Response.json(null);
    return Response.json({ Key: "documents/test-profile/test-doc/1.jpg" });
  } },
});
vi.mock("@/lib/supabase/client", () => ({ createClient: () => client }));

const jpeg = new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" });
const meta = {
  regions: [{ kind: "manual" as const, x: 0, y: 0, w: 2, h: 2 }],
  templateId: null, noIdentifierConfirmed: false, maskConfirmed: true, width: 2, height: 2,
};
beforeEach(() => { events.length = 0; });

it("B-0 실제 업로드는 사용자 스토리지에 가린 JPEG와 가림 확인을 보낸 뒤 작업을 등록한다", async () => {
  const id = await supabaseUploadTarget.createDocument("test-profile", "prescription");
  await supabaseUploadTarget.putPage(id, 1, jpeg, meta);
  await supabaseUploadTarget.enqueueMaskCheck(id, 1);
  expect(events.map(event => event.path)).toEqual([
    "/rest/v1/documents", "/rest/v1/documents", "/storage/v1/object/documents/test-profile/test-doc/1.jpg",
    "/rest/v1/document_pages", "/rest/v1/rpc/enqueue_mask_check",
  ]);
  expect(events[3].body).toMatchObject({ document_id: id, mask_regions: meta.regions, mask_confirmed_at: expect.any(String) });
});

it("B-0 가림 미확인 페이지는 보내지 않고 추출 실패 서류는 직접 입력으로 연결한다", async () => {
  await expect(supabaseUploadTarget.putPage("test-doc", 1, jpeg, { ...meta, maskConfirmed: false })).rejects.toThrow();
  expect(events).toEqual([]);
  expect(checkStateOf("failed", "extract_failed")).toBe("passed");
  expect(checkStateOf("failed", "mask_check_failed")).toBe("failed");
});
