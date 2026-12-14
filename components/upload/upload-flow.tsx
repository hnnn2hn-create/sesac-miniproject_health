"use client";
// SCR-03 서류 올리기 + SCR-04 가림 화면(PRD F-01-R1·R2·R2a·R2b·R3·R13, E1).
// 고르기 → 기기 안에서 정규화 → 서식 템플릿 미리 선택 + 직접 가리기 → 칠한 JPEG만 보내기.
// 원본 파일과 정규화 canvas는 이 화면 안에만 있고, 떠나면 비운다.
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { DocumentType } from "@/lib/data/types";
import { UploadInputError, type UploadErrorCode } from "@/lib/upload/limits";
import { normalizeFiles, releasePages, type NormalizedPage } from "@/lib/upload/normalize";
import {
  addManualRegion,
  canSend,
  moveRegion,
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
  | { kind: "sent" }
  | { kind: "error"; message: string };

const DOCUMENT_TYPES = Object.keys(ko.demo.upload.types) as DocumentType[];

/** 정규화한 페이지마다 템플릿을 고르고 영역을 미리 선택한다(F-01-R2a ①). */
export function initialPages(pages: readonly NormalizedPage[], documentType: DocumentType): PageToSend[] {
  return pages.map((page) => {
    const template = pickTemplate(documentType, page.width, page.height);
    return {
      page,
      templateId: template?.id ?? null,
      mask: { regions: template ? templateRegions(template, page.width, page.height) : [], noIdentifierConfirmed: false },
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
};

export function UploadFlow({ profileId, profileName, canEdit, target }: Props) {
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
  const updateRegion = (id: string, fn: (r: MaskRegion, page: NormalizedPage) => MaskRegion) =>
    updateMask((mask, page) => ({ ...mask, regions: mask.regions.map((r) => (r.id === id ? fn(r, page) : r)) }));

  const send = async () => {
    if (!canSend(pages.map((p) => p.mask))) return;
    setStep({ kind: "sending", done: 0, total: pages.length });
    try {
      await sendDocument(target, { profileId, documentType, pages }, (done, total) =>
        setStep({ kind: "sending", done, total }),
      );
      releasePages(pages.map((p) => p.page));
      setPages([]);
      setStep({ kind: "sent" });
    } catch (err) {
      setStep({ kind: "error", message: ko.demo.upload.sendFailed(err instanceof Error ? err.message : "") });
    }
  };

  if (step.kind === "sent") {
    return (
      <section aria-labelledby="sent" className="flex flex-col gap-3" data-testid="upload-sent">
        <h2 id="sent" className="text-xl font-bold">
          {ko.demo.mask.sentTitle}
        </h2>
        <p>{ko.demo.mask.sentBody}</p>
        <Button asChild size="lg">
          <Link href="/home">{ko.demo.mask.toHome}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/documents/new/review">{ko.demo.mask.sampleReview}</Link>
        </Button>
      </section>
    );
  }

  if (step.kind === "mask" || step.kind === "sending") {
    const page = pages[current];
    if (!page) return null;
    const ready = canSend(pages.map((p) => p.mask));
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
            updateMask((mask) => ({ ...mask, regions: removeRegion(mask.regions, id) }));
            setSelectedId(null);
          }}
          onAdd={() => {
            const id = `manual-${nextId.current++}`;
            updateMask((mask, p) => ({ ...mask, regions: addManualRegion(mask.regions, p.width, p.height, id) }));
            setSelectedId(id);
          }}
          onConfirmNoNumber={(confirmed) => updateMask((mask) => ({ ...mask, noIdentifierConfirmed: confirmed }))}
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
        {!ready && <p className="font-semibold text-destructive">{ko.demo.mask.sendNotReady}</p>}
        <Button type="button" size="lg" disabled={!ready || sending || !canEdit} onClick={send}>
          {sending ? ko.demo.mask.sending(step.done, step.total) : ko.demo.mask.send}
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
          {DOCUMENT_TYPES.map((t) => (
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
        <FilePick label={ko.demo.upload.gallery} accept="image/*" multiple disabled={!canEdit || step.kind === "working"} onChange={onFiles} />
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
