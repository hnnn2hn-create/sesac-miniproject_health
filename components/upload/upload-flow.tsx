"use client";
// SCR-03 서류 올리기 + SCR-04 가림 화면(PRD F-01-R1·R2·R2a·R2b·R3·R13, E1).
// 고르기 → 기기 안에서 정규화 → 서식 템플릿 미리 선택 + 직접 가리기 → 칠한 JPEG만 보내기.
// 원본 파일과 정규화 canvas는 이 화면 안에만 있고, 떠나면 비운다.
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { DocumentType, UploadStatus } from "@/lib/data/types";
import { MASK_CONFIRM_REQUIRED, UploadInputError, type UploadErrorCode } from "@/lib/upload/limits";
import { normalizeFiles, releasePages, type NormalizedPage } from "@/lib/upload/normalize";
import {
  addManualRegion,
  canSend,
  moveRegion,
  pageReady,
  removeRegion,
  resizeRegion,
  type MaskRegion,
  type PageMaskState,
} from "@/lib/upload/regions";
import { sendDocument, type PageToSend, type UploadTarget } from "@/lib/upload/send";
import { pickTemplate, templateRegions } from "@/lib/upload/templates";
import { MaskEditor } from "./mask-editor";

type Step =
  | { kind: "pick" }
  | { kind: "working" }
  | { kind: "mask" }
  | { kind: "sending"; done: number; total: number }
  | { kind: "sent"; documentId: string; check: CheckState }
  | { kind: "error"; message: string };

const DOCUMENT_TYPES = Object.keys(ko.demo.upload.types) as DocumentType[];

/** 가림 확인 결과(F-01-R2c ①). 화면은 documents.status만 본다(F-01-R13). */
export type CheckState = "checking" | "passed" | "failed" | "slow";

export function checkStateOf(status: UploadStatus["status"], failure?: UploadStatus["failure_code"]): CheckState {
  if (status === "failed") return failure === "extract_failed" ? "passed" : "failed";
  if (status === "uploaded" || status === "verifying") return "checking";
  return "passed";
}

/** 상태 조회 간격과 기다리는 최대 시간. 넘으면 "늦어지고 있어요"를 보인다. */
export const CHECK_POLL_MS = 1000;
export const CHECK_WAIT_MS = 60_000;

/** 정규화한 페이지마다 템플릿을 고르고 영역을 미리 선택한다(F-01-R2a ①). */
export function initialPages(pages: readonly NormalizedPage[], documentType: DocumentType): PageToSend[] {
  return pages.map((page) => {
    const template = pickTemplate(documentType, page.width, page.height);
    return {
      page,
      templateId: template?.id ?? null,
      mask: {
        regions: template ? templateRegions(template, page.width, page.height) : [],
        noIdentifierConfirmed: false,
        maskConfirmed: false,
      },
    };
  });
}

function PagePreview({ page }: { page: NormalizedPage }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = page.width;
    canvas.height = page.height;
    canvas.getContext("2d")?.drawImage(page.canvas, 0, 0);
    return () => {
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [page]);
  return <canvas ref={ref} className="size-full" />;
}

type Props = {
  profileId: string;
  profileName: string;
  canEdit: boolean;
  target: UploadTarget;
  localPrescription?: boolean;
};

export function UploadFlow({ profileId, profileName, canEdit, target, localPrescription = false }: Props) {
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [documentType, setDocumentType] = useState<DocumentType>("prescription");
  const [pages, setPages] = useState<PageToSend[]>([]);
  const [current, setCurrent] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const nextId = useRef(1);
  const pagesRef = useRef<PageToSend[]>([]);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // 보낸 뒤 가림 확인 결과를 기다린다. 통과하면 기기에 남은 원본 canvas를 비운다.
  const sentId = step.kind === "sent" && step.check === "checking" ? step.documentId : null;
  useEffect(() => {
    if (!sentId || !target.getStatus) return;
    const getStatus = target.getStatus;
    let stopped = false;
    const started = Date.now();
    const tick = async () => {
      if (stopped) return;
      const status = await getStatus(sentId).catch(() => null);
      if (stopped) return;
      const check = status ? checkStateOf(status.status, status.failure_code) : "checking";
      if (check !== "checking") {
        if (check === "passed") {
          releasePages(pagesRef.current.map((p) => p.page));
          setPages([]);
        }
        setStep({ kind: "sent", documentId: sentId, check });
        return;
      }
      if (Date.now() - started >= CHECK_WAIT_MS) {
        setStep({ kind: "sent", documentId: sentId, check: "slow" });
        return;
      }
      timer = setTimeout(tick, CHECK_POLL_MS);
    };
    let timer = setTimeout(tick, CHECK_POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sentId, target]);

  // 화면을 떠나면 정규화 canvas(원본 픽셀)를 비운다.
  useEffect(() => () => releasePages(pagesRef.current.map((p) => p.page)), []);

  const reset = () => {
    releasePages(pages.map((p) => p.page));
    setPages([]);
    setCurrent(0);
    setSelectedId(null);
    setStep({ kind: "pick" });
  };

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setStep({ kind: "working" });
    try {
      const normalized = await normalizeFiles(files);
      if (localPrescription && normalized.length !== 1) {
        releasePages(normalized);
        setStep({ kind: "error", message: "로컬에서는 처방전 한 페이지씩 저장할 수 있습니다." });
        return;
      }
      setPages(initialPages(normalized, documentType));
      setCurrent(0);
      setSelectedId(null);
      setStep({ kind: "mask" });
    } catch (err) {
      const code: UploadErrorCode = err instanceof UploadInputError ? err.code : "convert_failed";
      setStep({ kind: "error", message: ko.demo.upload.errors[code] });
    }
  };

  const updateMask = (fn: (mask: PageMaskState, page: NormalizedPage) => PageMaskState) => {
    setPages((all) => all.map((p, i) => (i === current ? { ...p, mask: fn(p.mask, p.page) } : p)));
  };
  /** 영역을 바꾸면 그 쪽의 가린 곳 확인을 지운다(옮긴 뒤 다시 확인). */
  const editRegions = (fn: (regions: MaskRegion[], page: NormalizedPage) => MaskRegion[]) =>
    updateMask((mask, page) => ({ ...mask, regions: fn(mask.regions, page), maskConfirmed: false }));
  const updateRegion = (id: string, fn: (r: MaskRegion, page: NormalizedPage) => MaskRegion) =>
    editRegions((regions, page) => regions.map((r) => (r.id === id ? fn(r, page) : r)));

  const send = async () => {
    if (!canSend(pages.map((p) => p.mask))) return;
    setStep({ kind: "sending", done: 0, total: pages.length });
    try {
      const documentId = await sendDocument(target, { profileId, documentType, pages }, (done, total) =>
        setStep({ kind: "sending", done, total }),
      );
      // 원본 canvas는 확인 결과가 나올 때까지 둔다: 거부되면 같은 화면에서 다시 칠한다(E1).
      setStep({ kind: "sent", documentId, check: "checking" });
    } catch (err) {
      setStep({ kind: "error", message: ko.demo.upload.sendFailed(err instanceof Error ? err.message : "") });
    }
  };

  if (step.kind === "sent") {
    const copy = localPrescription && step.check === "passed"
      ? { title: "가린 사진 저장 완료", body: "이 PC의 AI로 읽거나 직접 입력하고 확인해 주세요." }
      : ko.demo.mask.check[step.check];
    const failed = step.check === "failed";
    return (
      <section aria-labelledby="sent" className="flex flex-col gap-3" data-testid="upload-sent" data-check={step.check}>
        <h2 id="sent" className="text-xl font-bold">
          {copy.title}
        </h2>
        <p role={failed ? "alert" : "status"} className={failed ? "font-semibold text-destructive" : undefined}>
          {copy.body}
        </p>
        {failed && pages.length > 0 && (
          <Button
            type="button"
            size="lg"
            onClick={() => {
              // 확인에 실패했으니 가린 곳 확인도 처음부터 다시 받는다.
              setPages((all) => all.map((p) => ({ ...p, mask: { ...p.mask, maskConfirmed: false } })));
              setStep({ kind: "mask" });
            }}
          >
            {ko.demo.mask.check.remask}
          </Button>
        )}
        {failed && (
          <Button type="button" variant="outline" onClick={reset}>
            {ko.demo.mask.check.repick}
          </Button>
        )}
        {!failed && (
          <Button asChild size="lg">
            <Link href={localPrescription ? "/local" : "/home"}>{ko.demo.mask.toHome}</Link>
          </Button>
        )}
        {step.check === "passed" && (
          <Button asChild variant="outline">
            <Link href={localPrescription
              ? `/local?document=${encodeURIComponent(step.documentId)}`
              : `/documents/${encodeURIComponent(step.documentId)}/review`}>{localPrescription ? "처방 내용 읽고 확인하기" : ko.demo.mask.openReview}</Link>
          </Button>
        )}
      </section>
    );
  }

  if (step.kind === "mask" || step.kind === "sending") {
    const page = pages[current];
    if (!page) return null;
    const ready = canSend(pages.map((p) => p.mask));
    const missingNumberCheck = pages.some((p) => !pageReady(p.mask, false));
    const unconfirmed = MASK_CONFIRM_REQUIRED ? pages.flatMap((p, i) => (p.mask.maskConfirmed ? [] : [i + 1])) : [];
    const sending = step.kind === "sending";
    return (
      <>
        <p>{ko.demo.mask.intro}</p>
        <MaskEditor
          pageNo={current + 1}
          pageCount={pages.length}
          width={page.page.width}
          height={page.page.height}
          mask={page.mask}
          templateFound={page.templateId !== null}
          selectedId={selectedId}
          preview={<PagePreview page={page.page} />}
          onSelect={setSelectedId}
          onMove={(id, dx, dy) => updateRegion(id, (r, p) => moveRegion(r, dx, dy, p.width, p.height))}
          onResize={(id, dw, dh) => updateRegion(id, (r, p) => resizeRegion(r, dw, dh, p.width, p.height))}
          onRemove={(id) => {
            editRegions((regions) => removeRegion(regions, id));
            setSelectedId(null);
          }}
          onAdd={() => {
            const id = `manual-${nextId.current++}`;
            editRegions((regions, p) => addManualRegion(regions, p.width, p.height, id));
            setSelectedId(id);
          }}
          onConfirmNoNumber={(confirmed) => updateMask((mask) => ({ ...mask, noIdentifierConfirmed: confirmed }))}
          confirmRequired={MASK_CONFIRM_REQUIRED}
          onConfirmMask={(confirmed) => updateMask((mask) => ({ ...mask, maskConfirmed: confirmed }))}
        />
        {pages.length > 1 && (
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={current === 0} onClick={() => setCurrent((c) => c - 1)}>
              {ko.demo.mask.prev}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={current === pages.length - 1}
              onClick={() => setCurrent((c) => c + 1)}
            >
              {ko.demo.mask.next}
            </Button>
          </div>
        )}
        {missingNumberCheck && <p className="font-semibold text-destructive">{ko.demo.mask.sendNotReady}</p>}
        {unconfirmed.length > 0 && (
          <p className="font-semibold text-destructive" data-testid="mask-confirm-missing">
            {ko.demo.mask.confirmNotReady(unconfirmed)}
          </p>
        )}
        <Button type="button" size="lg" disabled={!ready || sending || !canEdit} onClick={send}>
          {sending ? ko.demo.mask.sending(step.done, step.total) : localPrescription ? "가린 사진을 이 PC에 저장" : ko.demo.mask.send}
        </Button>
        <Button type="button" variant="ghost" disabled={sending} onClick={reset}>
          {ko.demo.upload.retry}
        </Button>
      </>
    );
  }

  return (
    <>
      <p>{ko.demo.upload.intro}</p>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">{ko.demo.upload.typeLabel}</span>
        <select
          name="document_type"
          value={documentType}
          disabled={!canEdit}
          onChange={(e) => setDocumentType(e.target.value as DocumentType)}
          className="h-12 rounded-lg border border-input bg-background px-3 text-base"
        >
          {(localPrescription ? ["prescription" as const] : DOCUMENT_TYPES).map((t) => (
            <option key={t} value={t}>
              {ko.demo.upload.types[t]}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground">{profileName}</p>
      {step.kind === "working" && <p role="status">{ko.demo.upload.working}</p>}
      {step.kind === "error" && (
        <p role="alert" className="rounded-lg border border-destructive p-3 font-semibold text-destructive">
          {step.message}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {/* accept에 image/heic를 넣지 않는다: 형식은 파일 내용으로 판단(PRD 9장 이미지 처리 행). */}
        <FilePick label={ko.demo.upload.camera} accept="image/*" capture disabled={!canEdit || step.kind === "working"} onChange={onFiles} primary />
        <FilePick label={ko.demo.upload.gallery} accept="image/*" multiple={!localPrescription} disabled={!canEdit || step.kind === "working"} onChange={onFiles} />
        <FilePick label={ko.demo.upload.pdf} accept="application/pdf" disabled={!canEdit || step.kind === "working"} onChange={onFiles} />
      </div>
      <ul className="list-disc pl-6 text-muted-foreground">
        {ko.demo.upload.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </>
  );
}

function FilePick(props: {
  label: string;
  accept: string;
  capture?: boolean;
  multiple?: boolean;
  primary?: boolean;
  disabled: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const base =
    "flex h-12 items-center justify-center rounded-lg border px-5 text-base font-semibold has-[:disabled]:opacity-50";
  return (
    <label className={`${base} ${props.primary ? "bg-primary text-primary-foreground" : "bg-background"} ${props.disabled ? "" : "cursor-pointer"}`}>
      {props.label}
      <input
        type="file"
        className="sr-only"
        accept={props.accept}
        capture={props.capture ? "environment" : undefined}
        multiple={props.multiple}
        disabled={props.disabled}
        onChange={props.onChange}
      />
    </label>
  );
}
