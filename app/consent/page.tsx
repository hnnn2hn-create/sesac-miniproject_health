import Link from "next/link";
import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { HOME_PATH, LOGIN_PATH } from "@/lib/auth/routes";
import { MVP_CONSENT_TYPES } from "@/lib/consent";
import { errorMessage, ko } from "@/lib/copy/ko";
import { getCurrentClaims } from "@/lib/supabase/server";
import { grantConsent, withdrawConsent } from "./actions";

// 시각은 Asia/Seoul로 명시해 보여 준다(MVP-SPEC 2절).
const timeFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  dateStyle: "medium",
  timeStyle: "short",
});

type GrantedConsent = { type: string; version: string; granted_at: string };

// 동의 화면(PRD 6.2 MVP 3종). 항목별로 동의하고 버전·시각을 저장한다. 철회(F-11-R1, S5-2)는 이용약관을 뺀 2종.
export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; granted?: string; withdrawn?: string }>;
}) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(LOGIN_PATH);

  const { error, granted, withdrawn } = await searchParams;
  const t = ko.consent;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .eq("account_user_id", claims.sub)
    .maybeSingle();

  // 정보주체 본인이 준 유효 동의만(TR-5가 인정하는 동의와 같은 기준)
  const current = new Map<string, GrantedConsent>();
  if (profile) {
    const { data } = await supabase
      .from("consents")
      .select("type, version, granted_at")
      .eq("profile_id", profile.id)
      .eq("granted_by_user_id", claims.sub)
      .is("withdrawn_at", null)
      .order("granted_at", { ascending: true });
    for (const row of (data ?? []) as GrantedConsent[]) current.set(row.type, row);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-6 py-10">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p>{t.disclaimer}</p>
      <p className="text-sm text-slate-700">{t.retention}</p>
      <p className="text-sm text-slate-600">{t.intro}</p>
      <FormMessage
        error={errorMessage(error) ?? (profile ? null : ko.errors.noProfile)}
        notice={withdrawn ? t.withdrawn : granted ? t.granted : null}
      />
      <ul className="flex flex-col gap-4">
        {MVP_CONSENT_TYPES.map((type) => {
          const item = t.items[type];
          const row = current.get(type);
          return (
            <li key={type} className="flex flex-col gap-2 rounded-md border border-slate-300 p-4">
              <h2 className="text-lg font-semibold">{item.title}</h2>
              <p className="text-sm text-slate-700">{item.description}</p>
              {row ? (
                <>
                  <p className="text-sm text-emerald-800">
                    {t.agreed} · {t.version} {row.version} · {t.agreedAt} {timeFormat.format(new Date(row.granted_at))}
                  </p>
                  <p className="text-sm text-slate-600">{t.effect[type]}</p>
                  {type !== "terms" && (
                    <form action={withdrawConsent}>
                      <input type="hidden" name="type" value={type} />
                      <button className="rounded-md border border-slate-400 px-4 py-2 font-semibold">{t.withdraw}</button>
                    </form>
                  )}
                </>
              ) : (
                <form action={grantConsent}>
                  {type === "terms" && (
                    <label className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" name="acknowledged" required />
                      {t.acknowledged}
                    </label>
                  )}
                  <input type="hidden" name="type" value={type} />
                  <button
                    disabled={!profile}
                    className="rounded-md bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    {t.agree}
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <Link href={HOME_PATH} className="text-teal-800 underline">
        {t.back}
      </Link>
    </main>
  );
}
