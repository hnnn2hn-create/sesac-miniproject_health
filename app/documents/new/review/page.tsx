// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인 예시: 가짜 추출 결과를 M-04 검증으로 필드 행으로 만들어 보여 준다. 저장하지 않음.
// 올린 서류의 실제 확인·저장은 /documents/[id]/review(S2-2).
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ReviewScreen } from "@/components/demo/screens/review";
import { MissingStore } from "@/components/demo/ui";
import { loadDemo } from "@/lib/demo/session";
import { fakeExtract } from "@/lib/extraction/fake";
import { buildFieldRows, findDuplicateDocument } from "@/lib/extraction/validate";

export default async function ReviewPage() {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const extraction = fakeExtract("prescription");
  const { rows } = buildFieldRows(extraction);
  const docs = await ctx.repo.listDocuments(ctx.selected.profile.id);
  const duplicate = findDuplicateDocument(docs, {
    document_type: extraction.document_type,
    issued_at: extraction.issued_at.value,
    institution_name: extraction.institution.value,
  });
  return (
    <AppShell {...ctx} active="home" path="/documents/new/review" switchProfile={switchProfileAction}>
      <ReviewScreen documentType="prescription" rows={rows} duplicate={duplicate !== null} />
    </AppShell>
  );
}
