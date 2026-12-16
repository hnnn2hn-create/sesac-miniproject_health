"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CONSENT_PATH, LOGIN_PATH } from "@/lib/auth/routes";
import { CONSENT_VERSIONS, isMvpConsentType } from "@/lib/consent";
import { getCurrentClaims } from "@/lib/supabase/server";

// 동의 1건(항목별)을 정보주체 본인 프로필에 저장한다. 버전은 서버 상수, 시각은 DB 기본값(granted_at = now()).
export async function grantConsent(formData: FormData) {
  // Server Action 안에서도 인가를 다시 검사한다(NFR-04). RLS(consents_insert)도 본인만 허용한다.
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(`${LOGIN_PATH}?error=unauthorized`);

  const type = formData.get("type");
  if (!isMvpConsentType(type) || (type === "terms" && formData.get("acknowledged") !== "on")) redirect(`${CONSENT_PATH}?error=invalidInput`);

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .eq("account_user_id", claims.sub)
    .maybeSingle();
  if (profileError) redirect(`${CONSENT_PATH}?error=consentFailed`);
  if (!profile) redirect(`${CONSENT_PATH}?error=noProfile`);

  // 같은 항목의 유효 동의가 이미 있으면 다시 넣지 않는다.
  const { data: existing, error: existingError } = await supabase
    .from("consents")
    .select("id")
    .eq("profile_id", profile.id)
    .eq("granted_by_user_id", claims.sub)
    .eq("type", type)
    .is("withdrawn_at", null)
    .limit(1);
  if (existingError) redirect(`${CONSENT_PATH}?error=consentFailed`);

  if (existing.length === 0) {
    const { error } = await supabase.from("consents").insert({
      profile_id: profile.id,
      granted_by_user_id: claims.sub,
      type,
      version: CONSENT_VERSIONS[type],
    });
    if (error) redirect(`${CONSENT_PATH}?error=consentFailed`);
  }

  revalidatePath(CONSENT_PATH);
  redirect(`${CONSENT_PATH}?granted=1`);
}

// 항목별 동의 철회(F-11-R1). RLS(consents_withdraw)가 정보주체 본인만, withdrawn_at null → 시각만 허용한다.
// 감사·링크 폐기·초대 무효화는 DB 트리거(consent_withdrawn)가 한다. 이용약관은 계정 삭제로 철회한다.
export async function withdrawConsent(formData: FormData) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(`${LOGIN_PATH}?error=unauthorized`);

  const type = formData.get("type");
  if (!isMvpConsentType(type) || type === "terms") redirect(`${CONSENT_PATH}?error=invalidInput`);

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .eq("account_user_id", claims.sub)
    .maybeSingle();
  if (profileError || !profile) redirect(`${CONSENT_PATH}?error=withdrawFailed`);

  const { error } = await supabase
    .from("consents")
    .update({ withdrawn_at: new Date().toISOString() })
    .eq("profile_id", profile.id)
    .eq("granted_by_user_id", claims.sub)
    .eq("type", type)
    .is("withdrawn_at", null);
  if (error) redirect(`${CONSENT_PATH}?error=withdrawFailed`);

  revalidatePath(CONSENT_PATH);
  redirect(`${CONSENT_PATH}?withdrawn=1`);
}
