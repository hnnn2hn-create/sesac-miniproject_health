"use server";
// PUB-01 열람(F-04-R7·R7b): 버튼을 눌러 보낸 POST(서버 동작)에서만 resolve_share_link를 부른다.
// 토큰은 해시로만 넘기고, 로그에 토큰·PIN·카드 내용을 남기지 않는다.
import type { PublicCardState } from "@/components/public/card-gate";
import { getRepository } from "@/lib/data";
import { isDemoMode } from "@/lib/demo/mode";
import { DemoStoreMissingError } from "@/lib/demo/store-file";
import { hashShareToken, isTokenShaped } from "@/lib/share/link";

export async function openSharedCardAction(_prev: PublicCardState, formData: FormData): Promise<PublicCardState> {
  const token = formData.get("token");
  const rawPin = formData.get("pin");
  const pin = typeof rawPin === "string" && rawPin.trim() !== "" ? rawPin.trim() : null;
  // [MVP 전용 — 0b B-0에서 바꿈] 지금은 시연 저장소만 있다. 시연 모드가 아니면 열 수 있는 링크가 없다.
  if (typeof token !== "string" || !isTokenShaped(token) || !isDemoMode()) return { status: "not_found", card: null };
  try {
    const { status, card } = await getRepository().resolveShareLink(hashShareToken(token), pin);
    return { status, card };
  } catch (e) {
    if (e instanceof DemoStoreMissingError) return { status: "not_found", card: null };
    throw e;
  }
}
