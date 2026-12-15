// [MVP 전용 — 0b B-0에서 삭제] 수동 입력(F-01-R7): 동의 없음(manual)·추출 실패(extract_failed) 서류, 또는 AI 결과 대신 직접 입력.
import { notFound } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ManualScreen } from "@/components/demo/screens/manual";
import { Empty, MissingStore, PageTitle, ViewOnlyHint } from "@/components/demo/ui";
import { ko } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";
import { EXTRACTABLE_TYPES, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { saveManualAction } from "../actions";

export default async function ManualEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { id } = await params;
  const review = await ctx.repo.getReview(id).catch((e) => {
    if (e instanceof DataAccessError) notFound();
    throw e;
  });
  const doc = review.document;
  const path = `/documents/${encodeURIComponent(id)}/manual`;
  const allowed =
    doc.status === "manual" || doc.status === "needs_review" || (doc.status === "failed" && doc.failure_code === "extract_failed");
  const type = doc.document_type;

  return (
    <AppShell {...ctx} active="home" path={path} switchProfile={switchProfileAction}>
      {!allowed || !EXTRACTABLE_TYPES.includes(type as ExtractableDocumentType) ? (
        <>
          <PageTitle title={ko.demo.manual.title} back="/home" />
          <Empty>{type === "other" ? ko.demo.manual.otherType : ko.demo.manual.notAllowed}</Empty>
        </>
      ) : (
        <>
          <ViewOnlyHint canEdit={review.can_edit} />
          <ManualScreen
            documentId={doc.id}
            documentType={type as ExtractableDocumentType}
            pages={review.pages}
            canEdit={review.can_edit}
            save={saveManualAction}
            reviewHref={`/documents/${encodeURIComponent(id)}/review`}
          />
        </>
      )}
    </AppShell>
  );
}
