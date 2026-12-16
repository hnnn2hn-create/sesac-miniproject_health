// 공유 링크 규칙(PRD F-04-R5·R6·R7·R10·R14). DB 함수(supabase/migrations/20261221120000_s3_2_share_links.sql)와 같은 규칙이다.
// 토큰은 원문을 저장하지 않고 SHA-256 16진수 해시만 둔다. 앱은 /s/[token]의 토큰을 해시해서 resolve_share_link에 넘긴다.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PreVisitCard } from "@/lib/card/aggregate";

/** 고를 수 있는 유효기간(시간, F-04-R14 SV-4). 기본 24시간(F-04-R6). */
export const SHARE_TTL_HOURS = [1, 6, 24] as const;
export type ShareTtlHours = (typeof SHARE_TTL_HOURS)[number];
export const DEFAULT_SHARE_TTL_HOURS: ShareTtlHours = 24;
/** PIN 오답이 이만큼 쌓이면 잠긴다(F-04-R6). */
export const PIN_MAX_FAILS = 5;
/** 만료·폐기 뒤 이 일수가 지나면 스냅샷을 파기한다(하루 한 번 돌아 "7일 안에", F-04-R10). */
export const SNAPSHOT_PURGE_DAYS = 6;

/** resolve_share_link 반환 상태(F-04-R7). not_found는 없는 토큰(차단 화면은 같다). */
export type ShareStatus = "ok" | "expired" | "revoked" | "locked" | "pin_required" | "pin_wrong" | "not_found";

/** 공개 화면(PUB-01) 머리글용 이름·나이(링크를 만들 때 스냅샷에 함께 고정). */
export type ShareSubject = { display_name: string; age: number };
/** share_links.card_snapshot: 생성 순간의 카드(F-04-R12). */
export type SharedCard = PreVisitCard & { generated_at: string; subject: ShareSubject };

/** 응답 헤더 3종(F-04-R5, AC-F04-5). proxy.ts가 /s/ 아래 모든 응답에 붙인다. */
export const SHARE_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export const SHARE_PATH_PREFIX = "/s/";

/** 가족 초대 링크(SCR-18, S4-4). 토큰이 주소에 있으므로 공유 링크와 같은 응답 헤더를 붙인다. */
export const INVITE_PATH_PREFIX = "/invite/";

export function isSharePath(pathname: string): boolean {
  return pathname.startsWith(SHARE_PATH_PREFIX) || pathname.startsWith(INVITE_PATH_PREFIX);
}

/** 32바이트(256비트) 난수 토큰, base64url 43자(F-04-R5 128비트 이상). */
export function newShareToken(): string {
  return randomBytes(32).toString("base64url");
}

const sha256Hex = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** 토큰의 SHA-256 16진수(DB private.sha256_hex와 같다). */
export function hashShareToken(token: string): string {
  return sha256Hex(token);
}

/** 주소의 토큰 모양 검사(base64url 20~100자). 아니면 조회하지 않는다. */
export function isTokenShaped(token: string): boolean {
  return /^[A-Za-z0-9_-]{20,100}$/.test(token);
}

export function isValidPin(pin: string): boolean {
  return /^[0-9]{6}$/.test(pin);
}

export function isShareTtl(hours: number): hours is ShareTtlHours {
  return (SHARE_TTL_HOURS as readonly number[]).includes(hours);
}

/** '소금$sha256(소금:PIN)'. PIN 원문은 저장하지 않는다. */
export function hashPin(pin: string, salt: string = randomBytes(16).toString("hex")): string {
  return `${salt}$${sha256Hex(`${salt}:${pin}`)}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const salt = stored.split("$", 1)[0];
  const a = Buffer.from(hashPin(pin, salt));
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 판정에 필요한 링크 상태. */
export type ShareLinkState = {
  expires_at: string;
  revoked_at: string | null;
  locked_at: string | null;
  pin_hash: string | null;
  pin_fail_count: number;
  max_views: number | null;
  view_count: number;
  card_snapshot: SharedCard | null;
};

/**
 * resolve_share_link의 판정(DB 함수와 같은 순서): 삭제 요청·폐기 → 만료·파기·조회 상한 → 잠금 → PIN 없음 → PIN 오답.
 * 오답이면 pin_fail_count를 올리고 5회째에 잠근다. ok면 view_count를 올린다. 반환한 patch를 링크에 적용한다.
 */
export function decideShareAccess(
  link: ShareLinkState,
  pin: string | null,
  now: Date,
  profileDeletionRequested: boolean,
): { status: Exclude<ShareStatus, "not_found">; patch: Partial<ShareLinkState> } {
  if (profileDeletionRequested || link.revoked_at) return { status: "revoked", patch: {} };
  if (Date.parse(link.expires_at) <= now.getTime() || !link.card_snapshot) return { status: "expired", patch: {} };
  if (link.max_views !== null && link.view_count >= link.max_views) return { status: "expired", patch: {} };
  if (link.locked_at) return { status: "locked", patch: {} };
  if (link.pin_hash) {
    if (!pin) return { status: "pin_required", patch: {} };
    if (!verifyPin(pin, link.pin_hash)) {
      const fails = link.pin_fail_count + 1;
      const locked = fails >= PIN_MAX_FAILS;
      return { status: locked ? "locked" : "pin_wrong", patch: { pin_fail_count: fails, locked_at: locked ? now.toISOString() : null } };
    }
  }
  return { status: "ok", patch: { view_count: link.view_count + 1 } };
}

/** 공유 관리 화면의 링크 상태(폐기 → 만료 → 잠김 → 열 수 있음 순). */
export function shareLinkState(
  link: { expires_at: string; revoked_at: string | null; locked_at: string | null },
  now: Date,
): "active" | "expired" | "revoked" | "locked" {
  if (link.revoked_at) return "revoked";
  if (Date.parse(link.expires_at) <= now.getTime()) return "expired";
  if (link.locked_at) return "locked";
  return "active";
}

/** 스냅샷 파기 대상인지(만료·폐기 중 이른 시각에서 6일 이상, F-04-R10). */
export function isSnapshotPurgeDue(link: Pick<ShareLinkState, "expires_at" | "revoked_at" | "card_snapshot">, now: Date): boolean {
  if (!link.card_snapshot) return false;
  const ended = Math.min(Date.parse(link.expires_at), link.revoked_at ? Date.parse(link.revoked_at) : Infinity);
  return ended <= now.getTime() - SNAPSHOT_PURGE_DAYS * 86_400_000;
}
