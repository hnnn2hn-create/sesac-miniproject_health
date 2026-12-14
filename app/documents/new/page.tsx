// [MVP 전용 — 0b B-0에서 삭제] SCR-03·04 서류 올리기와 가리기(S1-3). 칠한 이미지는 내 컴퓨터 폴더(.data/storage)에 저장된다.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { UploadScreen } from "@/components/demo/screens/upload";
import { MissingStore } from "@/components/demo/ui";
import { ko } from "@/lib/copy/ko";
import { loadDemo } from "@/lib/demo/session";

export default async function UploadPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active="home" path="/documents/new" switchProfile={switchProfileAction}>
      <UploadScreen
        profileId={ctx.selected.profile.id}
        profileName={ko.demo.viewing(ctx.selected.profile.display_name)}
        canEdit={ctx.selected.can_edit}
      />
    </AppShell>
  );
}
