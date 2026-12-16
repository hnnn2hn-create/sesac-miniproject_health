import { notFound } from "next/navigation";
import { selectHomeProfile } from "@/app/home/actions";
import { AppShell } from "@/components/demo/app-shell";
import { ManualScreen } from "@/components/demo/screens/manual";
import { Empty, PageTitle, ViewOnlyHint } from "@/components/demo/ui";
import { ko } from "@/lib/copy/ko";
import { readDocumentContext } from "@/lib/data/document-review";
import { EXTRACTABLE_TYPES, type ExtractableDocumentType } from "@/lib/extraction/schema";
import { readPrescriptionDrugCatalog } from "@/lib/meds/drug-catalog";
import { saveManualAction } from "../actions";

export default async function ManualEntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await readDocumentContext(id);
  if (!ctx) notFound();
  const { review } = ctx;
  const doc = review.document;
  const path = `/documents/${encodeURIComponent(id)}/manual`;
  const allowed =
    doc.status === "manual" || doc.status === "needs_review" || (doc.status === "failed" && doc.failure_code === "extract_failed");
  const type = doc.document_type;

  return (
    <AppShell {...ctx} active="home" path={path} switchProfile={selectHomeProfile} coreOnly>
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
            drugCatalog={type === "prescription" && review.can_edit ? await readPrescriptionDrugCatalog() : undefined}
            save={saveManualAction}
            reviewHref={`/documents/${encodeURIComponent(id)}/review`}
          />
        </>
      )}
    </AppShell>
  );
}
