"use server";

import type { PublicCardState } from "@/components/public/card-gate";
import { hashShareToken, isTokenShaped, type SharedCard, type ShareStatus } from "@/lib/share/link";
import { createClient } from "@/lib/supabase/server";

const statuses: readonly ShareStatus[] = ["ok", "expired", "revoked", "locked", "pin_required", "pin_wrong", "not_found"];

export async function openSharedCardAction(_prev: PublicCardState, formData: FormData): Promise<PublicCardState> {
  const token = formData.get("token");
  const rawPin = formData.get("pin");
  const pin = typeof rawPin === "string" && rawPin.trim() ? rawPin.trim() : null;
  const notFound = { status: "not_found", card: null } as const;
  if (typeof token !== "string" || !isTokenShaped(token)) return notFound;

  // 버튼을 통한 POST에서만 토큰의 해시로 공개 카드 조회를 요청한다.
  const client = await createClient();
  const { data, error } = await client.rpc("resolve_share_link", { p_token_hash: hashShareToken(token), p_pin: pin });
  const row = data?.[0] as { status: ShareStatus; card_snapshot: SharedCard | null } | undefined;
  if (error || !row || !statuses.includes(row.status)) return notFound;
  if (row.status === "ok" && !row.card_snapshot) return notFound;
  return { status: row.status, card: row.status === "ok" ? row.card_snapshot : null };
}
