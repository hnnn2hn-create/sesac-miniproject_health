"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인(WF-2) 시연: 가짜 AI 결과로 약 1행씩 확인한다. 저장하지 않는다.
// "⚠ 확인 필요" 필드를 모두 "값이 맞아요"로 확인해야 "이 약 확인"이 켜진다. 실제 확인·수정·저장은 S2-2.
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { Extraction } from "@/lib/extraction/schema";

type Prescription = Extract<Extraction, { document_type: "prescription" }>;
type ItemKey = keyof Prescription["fields"]["items"][number];

const FIELDS: ItemKey[] = ["drug_name", "dose_per_time", "dose_unit", "times_per_day", "total_days", "instructions"];

type Props = {
  extraction: Prescription;
  /** "items[1].total_days" 형식의 확인 필요 필드 경로. */
  attention: string[];
};

export function ReviewScreen({ extraction, attention }: Props) {
  const items = extraction.fields.items;
  const [index, setIndex] = useState(0);
  const [okFields, setOkFields] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState<Set<number>>(new Set());

  const flagged = (i: number, f: ItemKey) => attention.includes(`items[${i}].${f}`) || items[i][f].value === null;
  const pending = FIELDS.filter((f) => flagged(index, f) && !okFields.has(`${index}.${f}`));
  const item = items[index];
  const allDone = confirmed.size === items.length;

  return (
    <>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={ko.demo.back}>
          <Link href="/documents/new/mask">←</Link>
        </Button>
        <h1 className="text-2xl font-bold">{ko.demo.review.title}</h1>
      </div>
      <p className="text-muted-foreground">
        {ko.demo.review.source(extraction.institution.value ?? "", extraction.fields.prescribed_on.value ?? "")}
      </p>
      <Button variant="outline" disabled>
        {ko.demo.review.viewOriginal} · {ko.demo.soon}
      </Button>

      <section aria-labelledby="review-item" className="flex flex-col gap-3 rounded-lg border p-4">
        <h2 id="review-item" className="text-lg font-semibold">
          {ko.demo.review.itemOf(index + 1, items.length)}
          {confirmed.has(index) ? ` · ✔ ${ko.demo.review.confirmed}` : ""}
        </h2>
        <dl className="flex flex-col gap-2">
          {FIELDS.map((f) => {
            const v = item[f];
            const needs = flagged(index, f) && !okFields.has(`${index}.${f}`);
            return (
              <div key={f} className={needs ? "rounded-lg border-2 border-destructive p-2" : "p-2"}>
                <dt className="text-muted-foreground">{ko.demo.review.fields[f]}</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{v.value === null ? ko.demo.review.unreadable : String(v.value)}</span>
                  {needs && <span className="text-destructive">{ko.demo.review.needsCheck}</span>}
                </dd>
                {needs && (
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOkFields((s) => new Set(s).add(`${index}.${f}`))}
                    >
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
        <Button
          disabled={pending.length > 0 || confirmed.has(index)}
          onClick={() => {
            setConfirmed((s) => new Set(s).add(index));
            if (index < items.length - 1) setIndex(index + 1);
          }}
        >
          {ko.demo.review.confirmItem}
        </Button>
        {pending.length > 0 && <p className="text-destructive">{ko.demo.review.confirmItemDisabled}</p>}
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
