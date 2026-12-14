// [MVP 전용 — 0b B-0에서 삭제] SCR-03 서류 올리기(시연 뼈대). 실제 동작은 S1-3.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { UploadScreen } from "@/components/demo/screens/upload";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";

export default async function UploadPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active="home" path="/documents/new" switchProfile={switchProfileAction}>
      <UploadScreen canEdit={ctx.selected.can_edit} />
    </AppShell>
  );
}
