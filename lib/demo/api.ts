// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 Route Handler 공통: 시연 모드·같은 출처 확인, 오류 응답.
import "server-only";
import { NextResponse } from "next/server";
import { DataAccessError, getRepository, type Repository } from "@/lib/data";
import { isDemoMode } from "./mode";
import { DemoStoreMissingError } from "./store-file";

const STATUS: Record<DataAccessError["code"], number> = {
  forbidden: 403,
  not_found: 404,
  invalid: 400,
  already_checked: 409,
};

export function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** 시연 모드가 아니거나 다른 사이트에서 온 요청이면 응답을, 아니면 저장소를 돌려준다. */
export function demoRepository(request: Request): Repository | Response {
  if (!isDemoMode()) return jsonError(404, "not_found", "없는 경로입니다.");
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "forbidden", "다른 사이트에서 온 요청입니다.");
  }
  try {
    return getRepository();
  } catch (e) {
    if (e instanceof DemoStoreMissingError) return jsonError(503, "store_missing", e.message);
    throw e;
  }
}

export function dataErrorResponse(e: unknown): Response {
  if (e instanceof DataAccessError) return jsonError(STATUS[e.code], e.code, e.message);
  throw e;
}
