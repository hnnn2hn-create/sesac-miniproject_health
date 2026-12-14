// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] 가상 샘플 파일 1개.
import { demoRepository, jsonError } from "@/lib/demo/api";
import { readSample } from "@/lib/demo/samples";

export async function GET(request: Request, ctx: { params: Promise<{ name: string }> }) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  const { name } = await ctx.params;
  const bytes = readSample(name);
  if (!bytes) return jsonError(404, "not_found", "없는 샘플입니다.");
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
}
