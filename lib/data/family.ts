import "server-only";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, ConsentRequest, InvitationSummary, ProfileMember } from "@/lib/data/types";
import type { getCurrentClaims } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof getCurrentClaims>>["supabase"];

export async function readFamily(client: Client, selected: AccessibleProfile, profiles: AccessibleProfile[], userId: string) {
  const { profile } = selected;
  const [access, granted, incoming] = await Promise.all([
    client.from("profile_access").select("user_id,can_edit,is_manager")
      .eq("profile_id", profile.id).eq("can_view", true).is("revoked_at", null).order("user_id"),
    profile.account_user_id ? client.from("consents").select("type").eq("profile_id", profile.id)
      .eq("granted_by_user_id", profile.account_user_id).is("withdrawn_at", null) : null,
    selected.is_self ? client.from("consent_requests").select("id,profile_id,requested_by,types,created_at,resolved_at,result")
      .eq("profile_id", profile.id).is("resolved_at", null).order("created_at") : null,
  ]);
  if (access.error || granted?.error || incoming?.error) throw new Error("family_unavailable");

  const nameOf = (id: string | null) => profiles.find(p => id && p.profile.account_user_id === id)?.profile.display_name;
  const members: ProfileMember[] = (access.data ?? []).map((row, index) => ({
    ...row,
    display_name: nameOf(row.user_id) ?? ko.demo.family.memberFallback(index + 1),
    is_subject: row.user_id === profile.account_user_id,
    relation_label: null,
  }));
  const isManager = members.some(m => m.user_id === userId && m.is_manager);
  const list = isManager ? await client.from("invitations")
    .select("id,profile_id,kind,preset,created_by,created_at,expires_at,accepted_at,rejected_at")
    .eq("profile_id", profile.id).eq("kind", "access").is("accepted_at", null).is("rejected_at", null)
    .order("created_at", { ascending: false }) : null;
  if (list?.error) throw new Error("invitations_unavailable");

  const types = new Set((granted?.data ?? []).map(row => row.type));
  return {
    members, isManager, invitations: (list?.data ?? []) as InvitationSummary[],
    consent: { sensitive: types.has("sensitive"), overseas_transfer: types.has("overseas_transfer") },
    requests: ((incoming?.data ?? []) as ConsentRequest[]).map(request => ({
      ...request, requested_by_name: members.find(member => member.user_id === request.requested_by)?.display_name
        ?? nameOf(request.requested_by) ?? ko.home.familyChecker,
    })),
  };
}
