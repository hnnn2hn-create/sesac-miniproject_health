import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { UploadScreen } from "@/components/demo/screens/upload";
import { CONSENT_PATH, HOME_PATH, START_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { ACTIVE_PROFILE_COOKIE, readAccessibleProfiles } from "@/lib/data/home";
import { getCurrentClaims } from "@/lib/supabase/server";

export default async function UploadPage() {
  const { claims, supabase } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);
  const profiles = await readAccessibleProfiles(supabase, claims.sub);
  const selectedId = (await cookies()).get(ACTIVE_PROFILE_COOKIE)?.value;
  const selected = profiles.find(p => p.profile.id === selectedId) ?? profiles[0];
  if (!selected) redirect(HOME_PATH);

  const { data, error } = selected.profile.account_user_id ? await supabase.from("consents").select("id")
    .eq("profile_id", selected.profile.id).eq("granted_by_user_id", selected.profile.account_user_id)
    .eq("type", "sensitive").is("withdrawn_at", null).limit(1) : { data: [], error: null };
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-8">
      {error || !data?.length ? (
        <>
          <h1 className="text-2xl font-bold">{ko.demo.upload.title}</h1>
          <p>{error ? ko.home.loadFailed : ko.home.uploadPermission}</p>
          {selected.is_self && <Link href={CONSENT_PATH} className="text-primary underline">{ko.home.consent}</Link>}
          <Link href={HOME_PATH} className="text-primary underline">{ko.home.title}</Link>
        </>
      ) : (
        <UploadScreen profileId={selected.profile.id} profileName={ko.demo.viewing(selected.profile.display_name)}
          canEdit={selected.can_edit} />
      )}
    </main>
  );
}
