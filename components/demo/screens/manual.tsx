"use client";
// 수동 입력(F-01-R7, E2·E3): AI 추출과 같은 스키마 칸을 사람이 채운다.
// 처음에는 꼭 필요한 칸(8.3 critical + 기관·항목명)만 보이고 "더 입력하기"로 나머지를 펼친다(사용자 결정 ③).
// 저장하면 서버가 M-04를 계산해 provider = manual 행으로 저장하고(외부 LLM 호출 없음), 확인 화면으로 넘어간다.
import Link from "next/link";
import { useState } from "react";
import { DrugCandidateOptions } from "@/components/demo/drug-candidate-options";
import { OriginalPageLinks } from "@/components/demo/page-overlay";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import { fieldKind, fieldLeaf, manualFieldGroups, parseFieldInput, TYPE_TEMPLATES, unitOf } from "@/lib/extraction/fields";
import type { ExtractableDocumentType } from "@/lib/extraction/schema";
import { findDrugCandidates, type DrugCandidate } from "@/lib/meds/drug-candidates";
import type { SaveResult } from "./review";

type Props = {
  documentId: string;
  documentType: ExtractableDocumentType;
  pages: { id: string; page_no: number; localImageUrl?: string }[];
  canEdit: boolean;
  drugCatalog?: readonly DrugCandidate[];
  save: (input: { document_id: string; values: Record<string, string>; items: number; source_page: number }) => Promise<SaveResult>;
  reviewHref: string;
  homeHref?: string;
  initialValues?: Record<string, string>;
  initialItems?: number;
};

export function ManualScreen({ documentId, documentType, pages, canEdit, drugCatalog = [], save, reviewHref, homeHref = "/home", initialValues = {}, initialItems = 1 }: Props) {
  const t = TYPE_TEMPLATES[documentType];
  const [items, setItems] = useState(initialItems);
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [showMore, setShowMore] = useState(false);
  const [page, setPage] = useState(pages[0]?.page_no ?? 1);
  const [state, setState] = useState<{ kind: "idle" | "saving" } | { kind: "error"; message: string }>({ kind: "idle" });
  const { primary, more } = manualFieldGroups(documentType, items);
  const visible = new Set(showMore ? [...primary, ...more] : primary);
  const allPaths = [...primary, ...more];
  const groups = [...new Set(allPaths.map(unitOf))];
  const selectedPage = pages.find((entry) => entry.page_no === page);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.entries(values).some(([p, v]) => !parseFieldInput(p, v).ok)) {
      setState({ kind: "error", message: ko.demo.manual.invalid });
      return;
    }
    setState({ kind: "saving" });
    const result = await save({ document_id: documentId, values, items, source_page: page }).catch(() => ({ ok: false as const, code: "invalid" }));
    if (result.ok) {
      window.location.assign(reviewHref);
    } else {
      setState({ kind: "error", message: ko.demo.review.errors[result.code] ?? ko.demo.manual.failed });
    }
  };

  const field = (path: string) => {
    const kind = fieldKind(path);
    const value = values[path] ?? "";
    const invalid = values[path] !== undefined && !parseFieldInput(path, values[path]).ok;
    const candidates = canEdit && documentType === "prescription" && fieldLeaf(path) === "drug_name"
      ? findDrugCandidates(value, drugCatalog)
      : [];
    return (
      <div key={path} className="flex flex-col gap-1" data-field={path}>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">{ko.demo.review.fields[fieldLeaf(path)] ?? fieldLeaf(path)}</span>
          <input
            className="rounded-md border px-3 py-2 text-lg"
            name={path}
            type={kind === "date" ? "date" : "text"}
            inputMode={kind === "text" || kind === "date" ? undefined : "decimal"}
            value={value}
            disabled={!canEdit}
            onChange={(e) => setValues({ ...values, [path]: e.target.value })}
          />
          {invalid && <span className="text-destructive">{ko.demo.review.invalidNumber}</span>}
        </label>
        {!candidates.some(({ name }) => name === value) && (
          <DrugCandidateOptions candidates={candidates} onSelect={(name) => setValues((current) => ({ ...current, [path]: name }))} />
        )}
      </div>
    );
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={ko.demo.back}>
          <Link href={homeHref}>←</Link>
        </Button>
        <h1 className="text-2xl font-bold">{ko.demo.manual.title}</h1>
      </div>
      <p className="text-muted-foreground">{ko.demo.upload.types[documentType]}</p>
      <p>{ko.demo.manual.intro}</p>

      {pages.length > 0 && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">{ko.demo.manual.page}</span>
            <select className="rounded-md border px-3 py-2" value={page} onChange={(e) => setPage(Number(e.target.value))}>
              {pages.map((p) => (
                <option key={p.id} value={p.page_no}>
                  {ko.demo.review.sourcePage(p.page_no)}
                </option>
              ))}
            </select>
          </label>
          {selectedPage && <OriginalPageLinks pages={[selectedPage]} />}
        </div>
      )}

      <form onSubmit={submit} className="flex flex-col gap-4" data-testid="manual-form">
        {groups.map((g) => {
          const paths = allPaths.filter((p) => unitOf(p) === g && visible.has(p));
          if (paths.length === 0) return null;
          const m = /\[(\d+)\]$/.exec(g);
          return (
            <fieldset key={g} className="flex flex-col gap-3 rounded-lg border p-4">
              <legend className="px-1 font-semibold">{m ? ko.demo.manual.itemTitle(Number(m[1]) + 1) : ko.demo.review.docUnit}</legend>
              {paths.map(field)}
            </fieldset>
          );
        })}

        {t.itemKey && (
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={!canEdit} onClick={() => setItems(items + 1)}>
              {ko.demo.manual.addItem}
            </Button>
            <Button type="button" variant="outline" disabled={!canEdit || items <= 1} onClick={() => setItems(items - 1)}>
              {ko.demo.manual.removeItem}
            </Button>
          </div>
        )}
        <Button type="button" variant="ghost" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
          {showMore ? ko.demo.manual.less : ko.demo.manual.more}
        </Button>

        {state.kind === "error" && (
          <p role="alert" className="text-destructive">
            {state.message}
          </p>
        )}
        <Button type="submit" size="lg" disabled={!canEdit || state.kind === "saving"}>
          {state.kind === "saving" ? ko.demo.review.saving : ko.demo.manual.submit}
        </Button>
      </form>
    </>
  );
}
