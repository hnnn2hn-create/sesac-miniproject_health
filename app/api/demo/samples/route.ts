// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] 가상 샘플 목록.
import { NextResponse } from "next/server";
import { demoRepository } from "@/lib/demo/api";
import { readManifest } from "@/lib/demo/samples";

export async function GET(request: Request) {
  const repo = demoRepository(request);
  if (repo instanceof Response) return repo;
  return NextResponse.json(readManifest());
}
