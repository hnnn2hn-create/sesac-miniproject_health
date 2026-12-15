// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인(F-01-R6): 올린 서류의 최근 추출 결과(AI 또는 직접 입력)를 행 단위로 확인·저장한다.
import { notFound, redirect } from "next/navigation";
import { switchProfileAction } from "@/app/demo-actions";
import { AppShell } from "@/components/demo/app-shell";
import { ReviewScreen } from "@/components/demo/screens/review";
import { Empty, MissingStore, PageTitle } from "@/components/demo/ui";
import { ko } from "@/lib/copy/ko";
import { DataAccessError } from "@/lib/data";
import { loadDemo } from "@/lib/demo/session";
import { EXTRACTABLE_TYPES, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { findDuplicateDocument } from "@/lib/extraction/validate";
import { existingMedications, visitsOf } from "@/lib/records/review";
import { confirmReviewAction } from "../actions";

const REVIEWABLE = new Set(["needs_review", "manual", "failed"]);

export default async function DocumentReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { id } = await params;
  const review = await ctx.repo.getReview(id).catch((e) => {
    if (e instanceof DataAccessError) notFound();
    throw e;
  });
  const doc = review.document;
  const type = doc.document_type;
  const path = `/documents/${encodeURIComponent(id)}/review`;
  const manualHref = `/documents/${encodeURIComponent(id)}/manual`;

  let body: React.ReactNode;
  let isScreen = false;
  if (!REVIEWABLE.has(doc.status) || (doc.status === "failed" && doc.failure_code !== "extract_failed")) {
    body = <Empty>{doc.status === "extracting" || doc.status === "verifying" ? ko.demo.review.notReady : ko.demo.review.notReviewable}</Empty>;
  } else if (!review.extraction || !EXTRACTABLE_TYPES.includes(type as ExtractableDocumentType)) {
    // 동의 없음(manual)·추출 실패: 직접 입력부터(F-01-R7, E2·E3)
    redirect(manualHref);
  } else {
    const docs = await ctx.repo.listDocuments(doc.profile_id);
    const field = (p: string) => review.fields.find((f) => f.field_path === p)?.value_json;
    const duplicate = findDuplicateDocument(docs, {
      id: doc.id,
      document_type: type as string,
      issued_at: typeof field("issued_at") === "string" ? (field("issued_at") as string) : null,
      institution_name: typeof field("institution") === "string" ? (field("institution") as string) : null,
    });
    isScreen = true;
    body = (
      <ReviewScreen
        key={review.extraction.id}
        documentId={doc.id}
        extractionId={review.extraction.id}
        documentType={type as ExtractableDocumentType}
        rows={review.fields}
        pages={review.pages}
        duplicate={duplicate !== null}
        medications={existingMedications(review.medications, review.prescription_backed)}
        visits={visitsOf(review.records)}
        canEdit={review.can_edit}
        save={confirmReviewAction}
        manualHref={manualHref}
      />
    );
  }

  return (
    <AppShell {...ctx} active="home" path={path} switchProfile={switchProfileAction}>
      {isScreen ? null : <PageTitle title={ko.demo.review.title} back="/home" />}
      {body}
    </AppShell>
  );
}
