"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { START_PATH } from "@/lib/auth/routes";
import { isAllowedPushEndpoint, PUSH_ENDPOINT_MAX_LENGTH } from "@/lib/notify/endpoint";
import { isTimeOfDay } from "@/lib/notify/rules";
import { vapidConfig } from "@/lib/notify/vapid";
import { getCurrentClaims } from "@/lib/supabase/server";

const preferencesSchema = z.object({
  profileId: z.uuid(),
  quiet_start: z.string().refine(isTimeOfDay),
  quiet_end: z.string().refine(isTimeOfDay),
});

export async function saveNotificationPrefsAction(formData: FormData): Promise<void> {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  const parsed = preferencesSchema.safeParse({
    profileId: formData.get("profileId"),
    quiet_start: formData.get("quiet_start"),
    quiet_end: formData.get("quiet_end"),
  });
  if (!parsed.success) redirect("/notifications?notice=invalid");
  const { error } = await supabase.rpc("save_notification_preferences", {
    p_profile_id: parsed.data.profileId,
    p_dose: formData.get("dose") === "on",
    p_missed_dose: formData.get("missed_dose") === "on",
    p_quiet_start: parsed.data.quiet_start,
    p_quiet_end: parsed.data.quiet_end,
  });
  const notice = error?.code === "42501" ? "forbidden" : error ? "invalid" : "notify_saved";
  revalidatePath("/notifications");
  redirect(`/notifications?notice=${notice}`);
}

const endpointSchema = z.url({ protocol: /^https$/ }).max(PUSH_ENDPOINT_MAX_LENGTH).refine(isAllowedPushEndpoint);
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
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
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success || !vapidConfig()) return { ok: false };
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return { ok: false };
  const ua = (await headers()).get("user-agent") ?? "";
  const { error } = await supabase.rpc("register_push_subscription", {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
    p_user_agent_family: agentFamily(ua),
  });
  if (error) return { ok: false };
  revalidatePath("/notifications");
  return { ok: true };
}

export async function isPushSubscribedAction(endpoint: unknown): Promise<boolean> {
  const parsed = endpointSchema.safeParse(endpoint);
  if (!parsed.success) return false;
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return false;
  const { data, error } = await supabase.from("push_subscriptions").select("id")
    .eq("endpoint", parsed.data).eq("user_id", claims.sub).maybeSingle();
  if (error) throw new Error("push_subscription_unavailable");
  return Boolean(data);
}

export async function unsubscribePushAction(endpoint: unknown): Promise<{ ok: boolean }> {
  const parsed = endpointSchema.safeParse(endpoint);
  if (!parsed.success) return { ok: false };
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) return { ok: false };
  const { data, error } = await supabase.from("push_subscriptions").delete()
    .eq("endpoint", parsed.data).eq("user_id", claims.sub).select("id").maybeSingle();
  if (error || !data) return { ok: false };
  revalidatePath("/notifications");
  return { ok: true };
}
