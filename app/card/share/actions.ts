"use server";
// [MVP 전용 — 0b B-0에서 삭제] SCR-09 공유 링크 동작. 권한은 저장소(create/revoke/unlock_share_link와 같은 규칙)가 다시 검사한다.
// 토큰 원문은 만든 응답에만 담고 로그·주소·쿠키에 남기지 않는다.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { CreateShareState } from "@/components/demo/share-create-form";
import { ko, type NoticeCode } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";
import { SHARE_PATH_PREFIX } from "@/lib/share/link";

async function context() {
  const ctx = await loadDemo();
  if (!ctx) redirect("/home");
  return ctx;
}

/** 링크 주소의 앞부분(요청한 주소 그대로). */
async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function createShareLinkAction(_prev: CreateShareState, formData: FormData): Promise<CreateShareState> {
  const ctx = await context();
  const ttl = Number(formData.get("ttl"));
  const rawPin = formData.get("pin");
  const pin = typeof rawPin === "string" && rawPin.trim() !== "" ? rawPin.trim() : null;
  try {
    const { token } = await ctx.repo.createShareLink(ctx.selected.profile.id, { ttlHours: ttl, pin });
    revalidatePath("/card/share");
    return { url: `${await origin()}${SHARE_PATH_PREFIX}${token}`, error: null };
  } catch (e) {
    if (e instanceof DataAccessError) return { url: null, error: ko.demo.share.errors[e.code] ?? ko.demo.share.errors.invalid };
    throw e;
  }
}

async function linkAction(formData: FormData, run: (id: string) => Promise<void>, done: NoticeCode) {
  await context();
  const id = formData.get("linkId");
  let notice: NoticeCode = done;
  try {
    if (typeof id !== "string") throw new DataAccessError("invalid", "링크가 없습니다.");
    await run(id);
  } catch (e) {
    if (!(e instanceof DataAccessError)) throw e;
    notice = e.code;
  }
  revalidatePath("/card/share");
  redirect(`/card/share?notice=${notice}`);
}

export async function revokeShareLinkAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await linkAction(formData, (id) => ctx.repo.revokeShareLink(id), "share_revoked");
}

export async function unlockShareLinkAction(formData: FormData): Promise<void> {
  const ctx = await context();
  await linkAction(formData, (id) => ctx.repo.unlockShareLink(id), "share_unlocked");
}
