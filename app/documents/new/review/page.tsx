// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인 시연: 가짜 추출 결과, 저장하지 않음. 실제 확인·저장은 S2-2.
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ReviewScreen } from "@/components/demo/screens/review";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";
import { FAKE_ATTENTION, fakeExtract } from "@/lib/extraction/fake";

export default async function ReviewPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  return (
    <AppShell {...ctx} active="home" path="/documents/new/review" switchProfile={switchProfileAction}>
      <ReviewScreen extraction={fakeExtract("prescription")} attention={FAKE_ATTENTION.prescription.map((a) => a.path)} />
    </AppShell>
  );
}
