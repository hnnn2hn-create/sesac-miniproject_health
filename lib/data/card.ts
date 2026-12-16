import "server-only";
import { CARD_SCHEMA_VERSION, type PreVisitCard } from "@/lib/card/aggregate";
import type { AccessibleProfile, ShareLinkSummary } from "@/lib/data/types";
import { ko } from "@/lib/copy/ko";
import type { getCurrentClaims } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof getCurrentClaims>>["supabase"];

export async function readCard(client: Client, profileId: string, asOf: Date): Promise<PreVisitCard | null> {
  const { data, error } = await client.rpc("build_card", { p_profile_id: profileId, p_as_of: asOf.toISOString() });
  if (error || !data || data.card_schema_version !== CARD_SCHEMA_VERSION || !data.blocks) return null;
  return data as PreVisitCard;
}

export async function readCardLinks(client: Client, profileId: string, profiles: AccessibleProfile[]): Promise<ShareLinkSummary[] | null> {
  const { data, error } = await client.from("share_links")
    .select("id,profile_id,created_by,card_schema_version,created_at,expires_at,revoked_at,snapshot_purged_at,has_pin,pin_fail_count,locked_at,max_views,view_count")
    .eq("profile_id", profileId).order("created_at", { ascending: false });
  if (error || !data) return null;
  return data.map(link => ({
    ...link,
    created_by_name: profiles.find(p => link.created_by && p.profile.account_user_id === link.created_by)?.profile.display_name
      ?? ko.home.guestName,
  }));
}
