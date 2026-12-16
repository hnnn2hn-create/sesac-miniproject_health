import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { expect, it } from "vitest";
import { ko } from "@/lib/copy/ko";
import { manualRows } from "@/lib/extraction/fields";
import { EXTRACTION_SCHEMA_VERSION } from "@/lib/extraction/schema";
import type { FieldRow } from "@/lib/extraction/validate";
import { planFromSubmission } from "@/lib/records/review";
import { documentObjectPath, hasApp1Segment } from "@/lib/upload/limits";
import { toStoredRegions } from "@/lib/upload/regions";
import { KR_PRESCRIPTION_V1, templateRegions } from "@/lib/upload/templates";
import { checkPage } from "@/lib/worker/mask-check";

it("B-0 가상 처방전 1장 업로드 권한·가림 검사·직접 입력·확정 저장", async () => {
  // 실제 사진 대신 가상으로 만든 표준 처방전 한 장을 쓴다.
  const { data: original, info } = await sharp(
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100"><rect width="800" height="1100" fill="#fff"/><text x="52" y="155" font-size="34">Synthetic Prescription</text><text x="153" y="197" font-size="18">TEST PATIENT</text><text x="533" y="197" font-size="18">TEST ID 1234</text><text x="55" y="580" font-size="30">2026-11-02 / 1 tablet / 3 times / 5 days</text></svg>'),
  ).jpeg().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const regions = toStoredRegions(templateRegions(KR_PRESCRIPTION_V1, width, height));
  const sample = sharp(original).composite(regions.map(r => ({
    input: { create: { width: r.w, height: r.h, channels: 3 as const, background: "#000" } },
    left: r.x, top: r.y,
  })));
  const jpeg = await sample.jpeg({ quality: 90 }).toBuffer();
  const pageMeta = {
    page_no: 1, mask_regions: regions, template_id: KR_PRESCRIPTION_V1.id,
    no_identifier_confirmed: false, width_px: width, height_px: height,
  };
  expect(await checkPage(original, pageMeta, 1)).toMatchObject({ ok: false, reason: "not_painted" });
  expect(await checkPage(jpeg, pageMeta, 1)).toMatchObject({ ok: true });
  expect(hasApp1Segment(jpeg)).toBe(false);

  const guest = "00000000-0000-0000-0000-0000000000a1";
  const stranger = "00000000-0000-0000-0000-0000000000a2";
  const db = await PGlite.create();
  try {
    await db.exec(readFileSync("supabase/tests/_stub_supabase.sql", "utf8"));
    const dir = "supabase/migrations";
    for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    await db.query("insert into auth.users (id) values ($1), ($2)", [guest, stranger]);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [guest]);
    const profile = (await db.query<{ id: string }>(
      "select public.create_own_profile('가상이용자', '1980-01-01') as id",
    )).rows[0].id;
    await db.query("insert into public.consents (profile_id, granted_by_user_id, type, version) values ($1,$2,'sensitive','test')", [profile, guest]);
    const doc = (await db.query<{ id: string }>(
      "insert into public.documents (profile_id, document_type, document_type_source) values ($1,'prescription','user') returning id",
      [profile],
    )).rows[0].id;
    const path = documentObjectPath(profile, doc, 1);
    // Storage HTTP는 로컬 DB의 Storage 정책으로 대체한다. JPEG 자체는 위의 실제 검사에 사용했다.
    await db.query("insert into storage.objects (bucket_id, name) values ('documents',$1)", [path]);
    await db.query(
      "insert into public.document_pages(document_id,page_no,storage_path,mask_regions,template_id,width_px,height_px,mask_confirmed_at) values ($1,1,$2,$3,$4,$5,$6,now())",
      [doc, path, JSON.stringify(regions), KR_PRESCRIPTION_V1.id, width, height],
    );
    await db.query("select public.enqueue_mask_check($1, 1)", [doc]);
    expect((await db.query("select status from public.documents")).rows).toEqual([{ status: "verifying" }]);

    // 메모리 DB의 소유자가 워커 RPC를 실행한다. 운영 자격 증명은 쓰지 않는다.
    await db.exec("reset role");
    const mask = (await db.query<{ id: string }>("select id from public.claim_jobs(1,array['mask_check']::public.job_kind[])")).rows[0].id;
    await db.query("select public.mask_check_pass($1)", [mask]);
    const extract = (await db.query<{ id: string }>("select id from public.claim_jobs(1,array['extract']::public.job_kind[])")).rows[0].id;
    // 외부 처리 동의가 없는 방문자의 직접 입력 흐름을 확인한다. 외부 모델은 호출하지 않는다.
    expect((await db.query("select outcome from public.begin_extraction($1,'anthropic','unconfigured','v1','1.3.0')", [extract])).rows)
      .toEqual([{ outcome: "manual" }]);

    await db.exec("reset role; set role authenticated");
    const rawValues = {
      prescribed_on: "2026-11-02", institution: "가상내과의원", department: "내과",
      "items[0].drug_name": "가상정 10mg", "items[0].dose_per_time": 1,
      "items[0].dose_unit": "정", "items[0].times_per_day": 3, "items[0].total_days": 5,
    };
    const fields = manualRows("prescription", rawValues, 1, 1);
    expect(fields).not.toBeNull();
    const ext = (await db.query<{ id: string }>("select public.save_manual_extraction($1,$2,$3) as id", [
      doc, EXTRACTION_SCHEMA_VERSION, JSON.stringify(fields),
    ])).rows[0].id;
    const savedRows = (await db.query<FieldRow>("select * from public.extraction_fields where extraction_id = $1", [ext])).rows;
    const result = planFromSubmission({
      documentType: "prescription", rows: savedRows, medications: [], visits: [], now: new Date(),
      titles: ko.demo.records.titles,
    }, {
      edits: {}, checked: savedRows.filter(f => f.needs_attention).map(f => f.field_path),
      line_choices: {}, merge_decisions: {},
    });
    if (!result.ok) throw new Error(result.code);
    await db.query("select public.confirm_document($1,$2,$3,$4,$5)", [
      doc, ext, JSON.stringify(result.values), JSON.stringify(result.plan.records), JSON.stringify(result.plan.medications),
    ]);
    expect((await db.query("select status, identifier_masked from public.documents")).rows)
      .toEqual([{ status: "confirmed", identifier_masked: true }]);
    expect((await db.query("select record_type, department_code, user_confirmed from public.records where source_document_id=$1", [doc])).rows)
      .toContainEqual({ record_type: "prescription", department_code: "IM", user_confirmed: true });
    expect((await db.query("select drug_name_raw from public.medications")).rows).toEqual([{ drug_name_raw: "가상정 10mg" }]);

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [stranger]);
    expect((await db.query("select id from public.documents")).rows).toEqual([]);
    expect((await db.query("select id from public.records")).rows).toEqual([]);
  } finally {
    await db.close();
  }
}, 45000);
