"use server";
// SCR-21 알림 설정의 동작(F-15-R3·R5): 설정 저장, 이 기기 구독 추가·삭제, 시연 전용 알림 판정.
// 권한 검사는 저장소가 다시 한다(볼 수 없는 프로필이면 not_found). 지금 저장소는 시연 모드만 있다.
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { NoticeCode } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";
import { runDemoNotify } from "@/lib/demo/worker";
import { MISSED_AFTER_MS } from "@/lib/meds/doses";
import { isAllowedPushEndpoint, PUSH_ENDPOINT_MAX_LENGTH } from "@/lib/notify/endpoint";
import { vapidConfig } from "@/lib/notify/vapid";

async function context() {
  const ctx = await loadDemo();
  if (!ctx) redirect("/home");
  return ctx;
}

export async function saveNotificationPrefsAction(formData: FormData): Promise<void> {
  const ctx = await context();
  let notice: NoticeCode = "notify_saved";
  try {
    await ctx.repo.saveNotificationPrefs(String(formData.get("profileId") ?? ""), {
      dose: formData.get("dose") === "on",
      missed_dose: formData.get("missed_dose") === "on",
      quiet_start: String(formData.get("quiet_start") ?? ""),
      quiet_end: String(formData.get("quiet_end") ?? ""),
    });
  } catch (e) {
    if (!(e instanceof DataAccessError)) throw e;
    notice = e.code;
  }
  revalidatePath("/notifications");
  redirect(`/notifications?notice=${notice}`);
}

const subscriptionSchema = z.object({
  // 브라우저 푸시 서비스 주소만(허용 목록, DB 검사와 같다)
  endpoint: z.url({ protocol: /^https$/ }).max(PUSH_ENDPOINT_MAX_LENGTH).refine(isAllowedPushEndpoint),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(64) }),
});

/** 브라우저 이름만 남긴다(user_agent_family, 8.2). 전체 UA 문자열은 저장하지 않는다. */
function agentFamily(ua: string): string {
  if (/Edg\//.test(ua)) return "edge";
  if (/SamsungBrowser\//.test(ua)) return "samsung";
  if (/Chrome\//.test(ua)) return "chrome";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Safari\//.test(ua)) return "safari";
  return "other";
}

export async function subscribePushAction(subscription: unknown): Promise<{ ok: boolean }> {
  const ctx = await context();
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return { ok: false };
  const ua = (await headers()).get("user-agent") ?? "";
  try {
    await ctx.repo.addPushSubscription({
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      user_agent_family: agentFamily(ua),
    });
  } catch (e) {
    // 다른 사용자의 같은 주소·구독 5개 초과
    if (e instanceof DataAccessError) return { ok: false };
    throw e;
  }
  revalidatePath("/notifications");
  return { ok: true };
}

export async function unsubscribePushAction(endpoint: unknown): Promise<{ ok: boolean }> {
  const ctx = await context();
  if (typeof endpoint !== "string") return { ok: false };
  await ctx.repo.removePushSubscription(endpoint);
  revalidatePath("/notifications");
  return { ok: true };
}

/** [MVP 전용 — 0b B-0에서 삭제] 시연 모드 알림 판정 1회. missed면 2시간 뒤로 가정하고 미복용만 본다. */
export async function runDemoNotifyAction(mode: "now" | "missed"): Promise<{ sent: number; gone: number } | null> {
  await context();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost"}`;
  const vapid = vapidConfig(process.env, origin);
  if (!vapid) return null;
  const now = Date.now();
  const result =
    mode === "missed"
      ? await runDemoNotify(vapid, new Date(now + MISSED_AFTER_MS), ["missed_dose"])
      : await runDemoNotify(vapid, new Date(now));
  return { sent: result.sent, gone: result.removedSubscriptions };
}
