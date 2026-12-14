// [MVP 전용 — 0b B-0에서 삭제] SCR-04 가리기(시연: 예시 그림). 실제 동작은 S1-3.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { MaskScreen } from "@/components/demo/screens/upload";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function MaskPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active="home" path="/documents/new/mask" switchProfile={switchProfileAction}>
      <MaskScreen canEdit={ctx.selected.can_edit} />
    </AppShell>
  );
}
