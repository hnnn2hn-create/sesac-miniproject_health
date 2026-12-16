"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CreateShareState } from "@/components/demo/share-create-form";
import { HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko, type NoticeCode } from "@/lib/copy/ko";
import { readProfileContext } from "@/lib/data/home";
import { isShareTtl, isTokenShaped, isValidPin, SHARE_PATH_PREFIX } from "@/lib/share/link";
import { getCurrentClaims } from "@/lib/supabase/server";

export async function createShareLinkAction(_prev: CreateShareState, formData: FormData): Promise<CreateShareState> {
  const errors = ko.demo.share.errors;
  const ctx = await readProfileContext();
  if (!ctx?.selected?.can_edit) return { url: null, error: errors.forbidden };
  if (formData.get("profileId") !== ctx.selected.profile.id) return { url: null, error: errors.invalid };

  const ttl = Number(formData.get("ttl"));
  const rawPin = formData.get("pin");
  const pin = typeof rawPin === "string" && rawPin.trim() ? rawPin.trim() : null;
  if (!isShareTtl(ttl) || (pin !== null && !isValidPin(pin))) return { url: null, error: errors.invalid };

  const { data, error } = await ctx.supabase.rpc("create_share_link", {
    p_profile_id: ctx.selected.profile.id, p_ttl_hours: ttl, p_pin: pin,
  });
  const token = data?.[0]?.token;
  if (error || typeof token !== "string" || !isTokenShaped(token)) {
    return { url: null, error: error?.code === "42501" ? errors.forbidden : errors.invalid };
  }
  revalidatePath("/card/share");
  return { url: SHARE_PATH_PREFIX + token, error: null };
}

async function linkAction(formData: FormData, rpc: "revoke_share_link" | "unlock_share_link", done: NoticeCode) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  const id = formData.get("linkId");
  if (typeof id !== "string" || !id) redirect(HOME_PATH);

  const { error } = await supabase.rpc(rpc, { p_link_id: id });
  const notice = error ? (error.code === "42501" ? "forbidden" : "invalid") : done;
  revalidatePath("/card/share");
  redirect("/card/share?notice=" + notice);
}

export async function revokeShareLinkAction(formData: FormData) {
  await linkAction(formData, "revoke_share_link", "share_revoked");
}

export async function unlockShareLinkAction(formData: FormData) {
  await linkAction(formData, "unlock_share_link", "share_unlocked");
}
