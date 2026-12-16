import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { readTimeline, readTimelineRecord } from "@/lib/data/timeline";
import { buildTimeline, parseTimelineFilter } from "@/lib/records/timeline";

vi.mock("server-only", () => ({}));

const recordId = "10000000-0000-0000-0000-000000000001";
const record = {
  id: recordId, profile_id: "owned", title: "처방 기록", record_type: "prescription",
  occurred_on: "2026-11-02", institution_name: "가상내과의원",
  department_code: "IM-CARD", user_confirmed: true, source_document_id: "source",
};
const requests: URL[] = [];
let canView = true;

const client = createClient("http://127.0.0.1:54321", "local-test-key", {
  auth: { persistSession: false },
  global: { fetch: async input => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.pathname.endsWith("/records")) {
      return Response.json(canView ? [record] : []);
    }
    if (url.pathname.endsWith("/medications")) return Response.json([{ id: "med", drug_name_raw: "가상정" }]);
    if (url.pathname.endsWith("/document_pages")) return Response.json([{ id: "page", page_no: 1 }]);
    return Response.json([{ id: "source", document_type: "prescription" }]);
  } },
});

beforeEach(() => { requests.length = 0; canView = true; });

it("B-0 타임라인에 확정된 기록을 불러와 세부 진료과로 필터링한다", async () => {
  const timeline = await readTimeline(client, "owned");
  expect(requests.every(url => url.searchParams.get("profile_id") === "eq.owned")).toBe(true);
  const view = buildTimeline({ ...timeline, pending: [] }, parseTimelineFilter({ dept: "IM-CARD" }));
  expect(view.groups[0]?.entries[0]).toMatchObject({ kind: "record", record: { id: recordId } });
  expect(buildTimeline({ ...timeline, pending: [] }, parseTimelineFilter({ dept: "OS" })).groups).toHaveLength(0);
});

it("B-0 기록 상세는 가림을 확인하고 숨겨지지 않은 출처만 조회하며 권한 없으면 중단한다", async () => {
  const detail = await readTimelineRecord(client, recordId);
  expect(detail).toMatchObject({ record: { id: recordId }, medications: [{ id: "med" }], pages: [{ id: "page" }] });
  const page = requests.find(url => url.pathname.endsWith("/document_pages"));
  expect(page?.searchParams.get("masked_at")).toBe("not.is.null");
  expect(page?.searchParams.get("hidden_at")).toBe("is.null");

  canView = false;
  requests.length = 0;
  await expect(readTimelineRecord(client, recordId)).resolves.toBeNull();
  expect(requests).toHaveLength(1);
});
