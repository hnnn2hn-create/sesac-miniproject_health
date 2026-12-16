import { notFound, redirect } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { AutoRefresh } from "@/components/demo/auto-refresh";
import { ReviewScreen } from "@/components/demo/screens/review";
import { Empty, PageTitle } from "@/components/demo/ui";
import { ko } from "@/lib/copy/ko";
import { readDocumentContext } from "@/lib/data/document-review";
import { EXTRACTABLE_TYPES, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { findDuplicateDocument } from "@/lib/extraction/validate";
import { readPrescriptionDrugCatalog } from "@/lib/meds/drug-catalog";
import { existingMedications, visitsOf } from "@/lib/records/review";
import { confirmReviewAction } from "../actions";

const REVIEWABLE = new Set(["needs_review", "manual", "failed"]);

export default async function DocumentReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await readDocumentContext(id);
  if (!ctx) notFound();
  const { review } = ctx;
  const doc = review.document;
  const type = doc.document_type;
  const path = `/documents/${encodeURIComponent(id)}/review`;
  const manualHref = `/documents/${encodeURIComponent(id)}/manual`;

  let body: React.ReactNode;
  let isScreen = false;
  if (!REVIEWABLE.has(doc.status) || (doc.status === "failed" && doc.failure_code !== "extract_failed")) {
    const pending = doc.status === "extracting" || doc.status === "verifying";
    body = <>{pending && <AutoRefresh />}<Empty>{pending ? ko.demo.review.notReady : ko.demo.review.notReviewable}</Empty></>;
  } else if (!review.extraction || !EXTRACTABLE_TYPES.includes(type as ExtractableDocumentType)) {
    // 동의 없음(manual)·추출 실패: 직접 입력부터(F-01-R7, E2·E3)
    redirect(manualHref);
  } else {
    const docs = ctx.documents;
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
        drugCatalog={type === "prescription" && review.can_edit ? await readPrescriptionDrugCatalog() : undefined}
        save={confirmReviewAction}
        manualHref={manualHref}
      />
    );
  }

  return (
    <AppShell {...ctx} active="home" path={path} switchProfile={selectHomeProfile} coreOnly>
      {isScreen ? null : <PageTitle title={ko.demo.review.title} back="/home" />}
      {body}
    </AppShell>
  );
}
