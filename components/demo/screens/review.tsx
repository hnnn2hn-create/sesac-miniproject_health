"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인(WF-2) 시연: 가짜 AI 결과로 약 1행씩 확인한다. 저장하지 않는다.
// 강조·버튼 상태는 저장할 필드 행(lib/extraction/validate.ts, M-04)으로 정한다: AC-F01-3 모든 필드에 원본 페이지 표시,
// AC-F01-4 확인 필요 필드를 모두 "값이 맞아요"로 확인해야 "이 약 확인"이 켜짐, AC-F01-22 중복 서류 경고 1회.
// 실제 확인·수정·저장과 원본 페이지 이동은 S2-2.
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { Extraction } from "@/lib/extraction/schema";
import { canConfirmUnit, type FieldRow, itemIndexOf, pendingChecks } from "@/lib/extraction/validate";

type Prescription = Extract<Extraction, { document_type: "prescription" }>;
type ItemKey = keyof Prescription["fields"]["items"][number];

const FIELDS: ItemKey[] = ["drug_name", "dose_per_time", "dose_unit", "times_per_day", "total_days", "instructions"];

type Props = {
  extraction: Prescription;
  /** 저장할 필드 행(buildFieldRows 결과). */
  rows: FieldRow[];
  /** V-06: 같은 프로필·기관·발행일·유형으로 확정된 서류가 이미 있음. */
  duplicate?: boolean;
};

export function ReviewScreen({ extraction, rows, duplicate = false }: Props) {
  const items = extraction.fields.items;
  const [index, setIndex] = useState(0);
  const [okFields, setOkFields] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState<Set<number>>(new Set());
  const [dupState, setDupState] = useState<"none" | "showing" | "accepted">("none");

  const rowOf = (path: string) => rows.find((r) => r.field_path === path);
  const unitRows = rows.filter((r) => itemIndexOf(r.field_path) === index);
  const pending = pendingChecks(unitRows, okFields);
  const canConfirm = canConfirmUnit(unitRows, okFields);
  const item = items[index];
  const allDone = confirmed.size === items.length;

  const confirmCurrent = () => {
    // AC-F01-22: 저장 전에 한 번만 경고하고, 계속하면 진행한다.
    if (duplicate && dupState === "none") {
      setDupState("showing");
      return;
    }
    setConfirmed((s) => new Set(s).add(index));
    if (index < items.length - 1) setIndex(index + 1);
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={ko.demo.back}>
          <Link href="/documents/new">←</Link>
        </Button>
        <h1 className="text-2xl font-bold">{ko.demo.review.title}</h1>
      </div>
      <p className="text-muted-foreground">
        {ko.demo.review.source(extraction.institution.value ?? "", extraction.fields.prescribed_on.value ?? "")}
      </p>
      <Button variant="outline" disabled>
        {ko.demo.review.viewOriginal} · {ko.demo.soon}
      </Button>

      {dupState === "showing" && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border-2 border-destructive p-4">
          <p className="font-semibold">{ko.demo.review.duplicate.title}</p>
          <p>{ko.demo.review.duplicate.body}</p>
          <Button
            onClick={() => {
              setDupState("accepted");
              setConfirmed((s) => new Set(s).add(index));
              if (index < items.length - 1) setIndex(index + 1);
            }}
          >
            {ko.demo.review.duplicate.continue}
          </Button>
        </div>
      )}

      <section aria-labelledby="review-item" className="flex flex-col gap-3 rounded-lg border p-4">
        <h2 id="review-item" className="text-lg font-semibold">
          {ko.demo.review.itemOf(index + 1, items.length)}
          {confirmed.has(index) ? ` · ✔ ${ko.demo.review.confirmed}` : ""}
        </h2>
        <dl className="flex flex-col gap-2">
          {FIELDS.map((f) => {
            const path = `items[${index}].${f}`;
            const v = item[f];
            const row = rowOf(path);
            const needs = pending.some((p) => p.field_path === path);
            return (
              <div key={f} className={needs ? "rounded-lg border-2 border-destructive p-2" : "p-2"}>
                <dt className="flex justify-between text-muted-foreground">
                  <span>{ko.demo.review.fields[f]}</span>
                  {row && (
                    <a href={`#page-${row.source_page}`} className="underline" data-source-page={row.source_page}>
                      {ko.demo.review.sourcePage(row.source_page)}
                    </a>
                  )}
                </dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{v.value === null ? ko.demo.review.unreadable : String(v.value)}</span>
                  {needs && <span className="text-destructive">{ko.demo.review.needsCheck}</span>}
                </dd>
                {needs && (
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setOkFields((s) => new Set(s).add(path))}>
                      {ko.demo.review.confirmField}
                    </Button>
                    <Button size="sm" variant="ghost" disabled>
                      {ko.demo.review.editField} · {ko.demo.soon}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </dl>
        <Button disabled={!canConfirm || confirmed.has(index) || dupState === "showing"} onClick={confirmCurrent}>
          {ko.demo.review.confirmItem}
        </Button>
        {!canConfirm && <p className="text-destructive">{ko.demo.review.confirmItemDisabled}</p>}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          {ko.demo.review.prev}
        </Button>
        <Button variant="outline" disabled={index === items.length - 1} onClick={() => setIndex(index + 1)}>
          {ko.demo.review.next}
        </Button>
      </div>

      {allDone && (
        <div role="status" className="flex flex-col gap-3 rounded-lg bg-secondary p-4 text-secondary-foreground">
          <p className="font-semibold">{ko.demo.review.allDone}</p>
          <Button asChild>
            <Link href="/home">{ko.demo.review.goHome}</Link>
          </Button>
        </div>
      )}
      <p className="text-muted-foreground">{ko.demo.review.unconfirmedNote}</p>
    </>
  );
}
