// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] 브라우저가 정규화·칠한 결과를 받아 .data/s03에 저장한다.
// scripts/verify-s03.ts가 서버(sharp)에서 다시 읽어 크기·방향·가림 좌표(±1px)·EXIF 부재를 확인한다.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { demoRepository, jsonError } from "@/lib/demo/api";
import { S03_DIR } from "@/lib/demo/samples";

const resultSchema = z.object({
  sample: z.string().regex(/^[\w.-]+$/),
  pageNo: z.number().int().min(0).max(20),
  width: z.number().int().min(0),
  height: z.number().int().min(0),
  markerRed: z.boolean(),
  regions: z.array(z.object({ kind: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() })),
  error: z.string().nullable(),
  ms: z.number(),
});

export async function POST(request: Request) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const form = await request.formData();
  const parsed = resultSchema.safeParse(JSON.parse(String(form.get("result") ?? "null")));
  if (!parsed.success) return jsonError(400, "invalid", "결과 형식이 올바르지 않습니다.");
  mkdirSync(S03_DIR, { recursive: true });
  const r = parsed.data;
  const file = form.get("file");
  if (file instanceof Blob) {
    writeFileSync(join(S03_DIR, `${r.sample}-p${r.pageNo}.jpg`), new Uint8Array(await file.arrayBuffer()));
  }
  appendFileSync(join(S03_DIR, "results.jsonl"), `${JSON.stringify(r)}\n`);
  return NextResponse.json({ ok: true });
}
