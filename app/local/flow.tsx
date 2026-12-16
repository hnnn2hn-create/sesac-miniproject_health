"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ManualScreen } from "@/components/demo/screens/manual";
import { ReviewScreen, type SaveResult } from "@/components/demo/screens/review";
import { UploadFlow } from "@/components/upload/upload-flow";
import type { FieldRow } from "@/lib/extraction/validate";
import { itemCount } from "@/lib/extraction/fields";
import type { DrugCandidate } from "@/lib/meds/drug-candidates";
import type { UploadTarget } from "@/lib/upload/send";

const localHome = "/local";
const recordUrl = (id: string) => `/local?document=${encodeURIComponent(id)}`;
const dataUrl = (id: string, action: string) => `/local/data?id=${encodeURIComponent(id)}&action=${action}`;

const uploadTarget: UploadTarget = {
  async createDocument() {
    return crypto.randomUUID();
  },
  async putPage(id, pageNo, jpeg, meta) {
    if (pageNo !== 1) throw new Error("처방전은 한 페이지씩 저장할 수 있습니다.");
    const form = new FormData();
    form.append("file", jpeg, "masked.jpg");
    form.append("meta", JSON.stringify(meta));
    const result = await fetch(dataUrl(id, "upload"), { method: "POST", body: form });
    if (!result.ok) throw new Error("가린 이미지를 확인하지 못했습니다. 가림 영역을 다시 확인해 주세요.");
  },
  async enqueueMaskCheck() {
    // 가림 검사는 페이지를 저장하기 직전에 끝난다.
  },
  async getStatus() {
    return { status: "manual", failure_code: null };
  },
};

async function save(id: string, action: "draft" | "confirm", body: unknown): Promise<SaveResult> {
  return fetch(dataUrl(id, action), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }).then((response) => response.json());
}

export function LocalUpload() {
  return <UploadFlow profileId="local" profileName="이 PC에만 저장합니다." canEdit target={uploadTarget} localPrescription />;
}

export function LocalEntry({ id, draft, manual, drugCatalog }: {
  id: string;
  draft?: { id: string; rows: FieldRow[]; source?: "ollama" };
  manual: boolean;
  drugCatalog: readonly DrugCandidate[];
}) {
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function extract() {
    setExtracting(true);
    setError(null);
    try {
      const response = await fetch(dataUrl(id, "extract"), { method: "POST" });
      const result = await response.json();
      if (response.ok && result.ok) {
        window.location.assign(recordUrl(id));
        return;
      }
      setError(result.code === "busy"
        ? "다른 서류를 읽고 있습니다. 잠시 뒤 다시 눌러 주세요."
        : "자동으로 읽지 못했습니다. Ollama 실행 상태를 확인하거나 아래에서 직접 입력해 주세요.");
    } catch {
      setError("결과를 확인하지 못했습니다. 페이지를 다시 열어 확인하거나 직접 입력해 주세요.");
    }
    setExtracting(false);
  }
  const pages = [{ id, page_no: 1, localImageUrl: `/local/data?id=${encodeURIComponent(id)}&file=image` }];
  const reviewHref = recordUrl(id);
  if (!draft || manual) {
    return <>
      <div className="flex flex-col gap-2 rounded-lg border p-4">
        <Button onClick={extract} disabled={extracting}>이 PC의 AI로 처방전 읽기</Button>
        <p className="text-sm text-muted-foreground">가린 사진을 이 PC의 Ollama로 읽습니다. 몇 분 걸릴 수 있으며, 결과는 확인 후 저장합니다.</p>
        {extracting && <p role="status">처방전을 읽고 있습니다. 이 화면을 열어 두세요.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      {!extracting && <ManualScreen documentId={id} documentType="prescription" pages={pages} canEdit drugCatalog={drugCatalog}
      save={(input) => save(id, "draft", input)} reviewHref={reviewHref} homeHref={localHome}
      initialValues={Object.fromEntries((draft?.rows ?? []).map((row) => [row.field_path, String(row.value_json ?? "")]))}
      initialItems={draft ? itemCount("prescription", draft.rows) : 1} />}
    </>;
  }
  return (
    <>
      <p className="text-muted-foreground">{draft.source === "ollama"
        ? "AI가 읽은 내용입니다. 약 이름·용량·횟수를 가린 처방전과 비교해 확인하세요."
        : "직접 입력한 내용을 가린 처방전과 비교해 확인하세요."}</p>
      <ReviewScreen documentId={id} extractionId={draft.id} documentType="prescription" rows={draft.rows}
        pages={pages} canEdit drugCatalog={drugCatalog} save={(input) => save(id, "confirm", input)}
        manualHref={reviewHref + "&manual=1"} homeHref={localHome} timelineHref={localHome + "#timeline"} hideMedsAfterSave />
      <Link href={localHome + "#timeline"} className="text-primary underline">이 PC의 기록 보기</Link>
    </>
  );
}
