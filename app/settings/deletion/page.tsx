import { redirect } from "next/navigation";
import { FormMessage } from "@/app/form-message";
import { DeletionScreen } from "@/components/demo/screens/privacy";
import { PageTitle } from "@/components/demo/ui";
import { SETTINGS_PATH, START_PATH } from "@/lib/auth/routes";
import { errorMessage, ko, noticeMessage } from "@/lib/copy/ko";
import type { DeletionRequest } from "@/lib/data/types";
import { getCurrentClaims } from "@/lib/supabase/server";
import { requestAccountDeletion, requestProfileDeletion } from "../actions";

type Props = { searchParams: Promise<{ error?: string; notice?: string }> };

export default async function SettingsDeletionPage({ searchParams }: Props) {
  const { supabase, claims } = await getCurrentClaims();
  if (!claims) redirect(START_PATH);

  const [{ error, notice }, requests, own] = await Promise.all([
    searchParams,
    supabase.rpc("my_deletion_requests"),
    supabase.from("profiles").select("id").eq("account_user_id", claims.sub)
      .is("deletion_requested_at", null).maybeSingle(),
  ]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-5 px-5 py-10">
      {requests.error || own.error ? (
        <>
          <PageTitle title={ko.demo.privacy.deletionTitle} back={SETTINGS_PATH} />
          <FormMessage error={ko.home.loadFailed} />
        </>
      ) : (
        <DeletionScreen
          requests={(requests.data ?? []) as DeletionRequest[]}
          ownProfileId={own.data?.id ?? null}
          notice={noticeMessage(notice)}
          requestProfile={requestProfileDeletion}
          requestAccount={requestAccountDeletion}
        />
      )}
      <FormMessage error={errorMessage(error)} />
    </main>
  );
}
