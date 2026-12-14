// [MVP 전용 — 0b B-0에서 삭제] SCR-17 가족·권한(시연 뼈대). 초대·철회는 S4-4.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { FamilyScreen } from "@/components/demo/screens/people";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function FamilyPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const members = await ctx.repo.listProfileMembers(ctx.selected.profile.id);
  return (
    <AppShell {...ctx} active="family" path="/family" switchProfile={switchProfileAction}>
      <FamilyScreen selected={ctx.selected} members={members} />
    </AppShell>
  );
}
