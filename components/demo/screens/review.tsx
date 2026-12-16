"use client";
// [MVP 전용 — 0b B-0에서 삭제] SCR-05 추출 확인(WF-2, F-01-R6): 약 1행(또는 명세서 항목 1줄)·서류 정보 단위로 확인한다.
// - 필드마다 "원본 N쪽" → 화면 위 원본 보기(가린 사진, 두 손가락 확대). 닫으면 보던 줄로 돌아온다.
// - "값 고치기"로 고치면 M-04를 다시 계산한다(lib/records/review.ts). ⚠ 칸을 모두 확인해야 그 줄을 확인할 수 있다(AC-F01-4).
// - 서류 정보 단위에서 진료과(M-07, ②③은 "추정")와 명세서 항목 분류(8.6)를 고른다.
// - 모두 확인하면 용법 충돌(MG-3)을 고르고 저장한다. 서버가 같은 함수로 계획을 다시 만들어 저장한다.
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { PageOverlay } from "@/components/demo/page-overlay";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import { fieldKind, fieldLeaf, itemCount, TYPE_TEMPLATES, unitOf } from "@/lib/extraction/fields";
import type { ExtractableDocumentType } from "@/lib/extraction/schema";
import { canConfirmUnit, type FieldRow, pendingChecks } from "@/lib/extraction/validate";
import { findDrugCandidates, type DrugCandidate } from "@/lib/meds/drug-candidates";
import { type ExistingMedication, type LineChoice, type MergeDecision, planConfirmation } from "@/lib/records/confirm";
import { DEPARTMENT_TABLE_STATUS, DEPARTMENTS, departmentByCode, type SameDayVisit } from "@/lib/records/departments";
import { departmentFor, deriveReview, type ReviewSubmission } from "@/lib/records/review";
import { kstDate } from "@/lib/date/kst";

export type SaveResult = { ok: true } | { ok: false; code: string };

type Props = {
  documentType: ExtractableDocumentType;
  rows: FieldRow[];
  /** 서류 머리말(유형 · 기관 · 날짜). */
  documentId?: string;
  extractionId?: string;
  /** 볼 수 있는 원본 페이지(가림 확인 통과, 숨기지 않음). */
  pages?: { id: string; page_no: number }[];
  /** V-06: 같은 프로필·기관·발행일·유형으로 확정된 서류가 이미 있음. */
  duplicate?: boolean;
  medications?: ExistingMedication[];
  visits?: SameDayVisit[];
  /** 테스트용 기준 시각(없으면 지금). */
  now?: string;
  canEdit?: boolean;
  drugCatalog?: readonly DrugCandidate[];
  /** 저장(Server Action). 없으면 시연 예시라 저장하지 않는다. */
  save?: (submission: ReviewSubmission) => Promise<SaveResult>;
  manualHref?: string;
  hideMedsAfterSave?: boolean;
};

const display = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export function ReviewScreen({
  documentType,
  rows: storedRows,
  documentId = "",
  extractionId = "",
  pages = [],
  duplicate = false,
  medications = [],
  visits = [],
  now,
  canEdit = true,
  drugCatalog = [],
  save,
  manualHref,
  hideMedsAfterSave = false,
}: Props) {
  const nowDate = useMemo(() => (now ? new Date(now) : new Date()), [now]);
  const t = TYPE_TEMPLATES[documentType];
  const n = itemCount(documentType, storedRows);
  // 확인 단위: 약 행(또는 명세서 항목) 먼저, 마지막에 서류 정보(WF-2)
  const units = useMemo(() => [...Array.from({ length: n }, (_, i) => `${t.itemKey}[${i}]`), "doc"], [n, t.itemKey]);

  const [index, setIndex] = useState(0);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ path: string; input: string; error: boolean } | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [lineChoices, setLineChoices] = useState<Record<number, LineChoice>>({});
  const [deptChoice, setDeptChoice] = useState<string | null | undefined>(undefined);
  const [decisions, setDecisions] = useState<Record<number, MergeDecision>>({});
  const [dupState, setDupState] = useState<"none" | "showing" | "accepted">("none");
  const [overlay, setOverlay] = useState<{ page: number } | null>(null);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; code: string }>({ kind: "idle" });
  const opener = useRef<HTMLElement | null>(null);

  const derived = deriveReview(documentType, storedRows, edits, nowDate);
  const rows = derived.ok ? derived.rows : storedRows;
  const values = derived.ok ? derived.values : Object.fromEntries(storedRows.map((r) => [r.field_path, r.value_json]));
  const edited = derived.ok ? derived.edited : new Set<string>();
  const okSet = new Set([...checked, ...edited]);

  const unit = units[index];
  const unitRows = rows.filter((r) => unitOf(r.field_path) === unit);
  const pending = pendingChecks(unitRows, okSet);
  const canConfirm = canConfirmUnit(unitRows, okSet);
  const allDone = units.every((u) => confirmed.has(u));

  const department = departmentFor(documentType, values, visits, deptChoice);
  const plan = planConfirmation({
    documentType,
    values,
    lineChoices,
    department,
    existing: medications,
    mergeDecisions: decisions,
    today: kstDate(nowDate),
    titles: ko.demo.records.titles,
  });

  const unitTitle = (u: string, i: number) =>
    u === "doc"
      ? ko.demo.review.docUnit
      : t.itemKey === "lines"
        ? ko.demo.review.lineOf(i + 1, n)
        : ko.demo.review.itemOf(i + 1, n);
  const confirmLabel = unit === "doc" ? ko.demo.review.confirmDoc : t.itemKey === "lines" ? ko.demo.review.confirmLine : ko.demo.review.confirmItem;

  const markConfirmed = () => {
    setConfirmed((s) => new Set(s).add(unit));
    const next = units.findIndex((u, i) => i > index && !confirmed.has(u));
    if (next >= 0) setIndex(next);
  };
  const confirmCurrent = () => {
    // AC-F01-22: 저장 전에 한 번만 경고하고, 계속하면 진행한다.
    if (duplicate && dupState === "none") {
      setDupState("showing");
      return;
    }
    markConfirmed();
  };
  const unconfirm = (path: string) => {
    const u = unitOf(path);
    setConfirmed((s) => {
      const next = new Set(s);
      next.delete(u);
      return next;
    });
  };
  const applyEdit = (path: string, input: string) => {
    const nextEdits = { ...edits, [path]: input };
    if (!deriveReview(documentType, storedRows, nextEdits, nowDate).ok) {
      setEditing({ path, input, error: true });
      return;
    }
    setEdits(nextEdits);
    unconfirm(path);
    if (t.itemKey === "items" && unit !== "doc") {
      setDecisions((current) => {
        const next = { ...current };
        delete next[index];
        return next;
      });
    }
    setEditing(null);
  };

  const openPage = (page: number, el: HTMLElement) => {
    opener.current = el;
    setOverlay({ page });
  };
  const closeOverlay = () => {
    setOverlay(null);
    // 닫으면 보던 줄(누른 링크)로 돌아간다.
    requestAnimationFrame(() => opener.current?.focus());
  };

  const submit = async () => {
    if (!save) return;
    setStatus({ kind: "saving" });
    const result = await save({
      document_id: documentId,
      extraction_id: extractionId,
      edits,
      checked: [...checked],
      line_choices: lineChoices,
      department_code: deptChoice,
      merge_decisions: decisions,
    }).catch(() => ({ ok: false as const, code: "invalid" }));
    setStatus(result.ok ? { kind: "saved" } : { kind: "error", code: result.code });
  };

  const header = ko.demo.review.source(
    ko.demo.upload.types[documentType],
    display(values.institution) ?? "",
    display(values[t.docFields[0]]) ?? display(values.issued_at) ?? "",
  );
  const overlayPage = overlay ? pages.find((p) => p.page_no === overlay.page) : undefined;

  if (status.kind === "saved") {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-lg bg-secondary p-4 text-secondary-foreground" data-testid="review-saved">
        <p className="font-semibold">{ko.demo.review.saved}</p>
        <Button asChild>
          <Link href="/timeline">{ko.demo.review.toTimeline}</Link>
        </Button>
        {!hideMedsAfterSave && <Button asChild variant="outline">
          <Link href="/meds">{ko.demo.review.toMeds}</Link>
        </Button>}
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={ko.demo.back}>
          <Link href="/home">←</Link>
        </Button>
        <h1 className="text-2xl font-bold">{ko.demo.review.title}</h1>
      </div>
      <p className="text-muted-foreground">{header}</p>
      <p className="text-muted-foreground">{ko.demo.review.progress(confirmed.size, units.length)}</p>
      {!save && <p className="text-muted-foreground">{ko.demo.review.sampleNote}</p>}
      {manualHref && canEdit && (
        <Link href={manualHref} className="text-primary underline">
          {ko.demo.review.manualLink}
        </Link>
      )}

      {dupState === "showing" && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border-2 border-destructive p-4">
          <p className="font-semibold">{ko.demo.review.duplicate.title}</p>
          <p>{ko.demo.review.duplicate.body}</p>
          <Button
            onClick={() => {
              setDupState("accepted");
              markConfirmed();
            }}
          >
            {ko.demo.review.duplicate.continue}
          </Button>
        </div>
      )}

      <nav aria-label={ko.demo.review.title} className="flex flex-wrap gap-2">
        {units.map((u, i) => (
          <Button key={u} size="sm" variant={i === index ? "default" : "outline"} aria-current={i === index} onClick={() => setIndex(i)}>
            {unitTitle(u, i)}
            {confirmed.has(u) ? " ✔" : ""}
          </Button>
        ))}
      </nav>

      <section aria-labelledby="review-unit" className="flex flex-col gap-3 rounded-lg border p-4" data-unit={unit}>
        <h2 id="review-unit" className="text-lg font-semibold">
          {unitTitle(unit, index)}
          {confirmed.has(unit) ? ` · ✔ ${ko.demo.review.confirmed}` : ""}
        </h2>
        <p className="text-muted-foreground">{ko.demo.review.original}</p>
        <dl className="flex flex-col gap-2">
          {unitRows.map((row) => {
            const path = row.field_path;
            const needs = pending.some((p) => p.field_path === path);
            const value = display(values[path]);
            const isEditing = editing?.path === path;
            const kind = fieldKind(path);
            const canSuggest = canEdit && documentType === "prescription" && fieldLeaf(path) === "drug_name"
              && drugCatalog.length > 0 && (isEditing || !edited.has(path));
            const candidates = canSuggest ? findDrugCandidates(isEditing ? editing.input : value ?? "", drugCatalog) : [];
            return (
              <div key={path} className={needs ? "rounded-lg border-2 border-destructive p-2" : "p-2"} data-field={path}>
                <dt className="flex justify-between gap-2 text-muted-foreground">
                  <span>{ko.demo.review.fields[fieldLeaf(path)] ?? fieldLeaf(path)}</span>
                  <button
                    type="button"
                    className="underline"
                    data-source-page={row.source_page}
                    onClick={(e) => openPage(row.source_page, e.currentTarget)}
                  >
                    {ko.demo.review.sourcePage(row.source_page)}
                  </button>
                </dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {isEditing ? (
                    <form
                      className="flex w-full flex-col gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        applyEdit(path, editing.input);
                      }}
                    >
                      <input
                        aria-label={ko.demo.review.fields[fieldLeaf(path)] ?? path}
                        className="rounded-md border px-3 py-2 text-lg"
                        type={kind === "date" ? "date" : "text"}
                        inputMode={kind === "text" || kind === "date" ? undefined : "decimal"}
                        value={editing.input}
                        onChange={(e) => setEditing({ path, input: e.target.value, error: false })}
                        autoFocus
                      />
                      <p className="text-sm text-muted-foreground">{ko.demo.review.editHint}</p>
                      {editing.error && <p className="text-destructive">{ko.demo.review.invalidNumber}</p>}
                      <div className="flex gap-2">
                        <Button size="sm" type="submit">
                          {ko.demo.review.saveEdit}
                        </Button>
                        <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                          {ko.demo.review.cancelEdit}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <span className="font-semibold">{value ?? (row.absent_reason ? ko.demo.review.empty : ko.demo.review.unreadable)}</span>
                      {edited.has(path) && <span className="text-primary">· {ko.demo.review.edited}</span>}
                      {needs && <span className="text-destructive">{ko.demo.review.needsCheck}</span>}
                    </>
                  )}
                  {candidates.length > 0 && (
                    <div className="flex w-full flex-col gap-2 rounded-lg border p-3">
                      <p className="font-semibold">{ko.demo.review.drugCandidates}</p>
                      <p className="text-sm text-muted-foreground">{ko.demo.review.drugCandidateHint}</p>
                      <ul className="flex flex-wrap gap-2">
                        {candidates.map(({ name, strength }) => (
                          <li key={name}>
                            <Button type="button" variant="outline" onClick={() => applyEdit(path, name)}
                              className="h-auto whitespace-normal text-left">
                              {name}{strength && ` · ${ko.demo.review.drugStrength(strength)}`}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {canSuggest && isEditing && editing.input.trim().length >= 2 && candidates.length === 0 && (
                    <p className="text-sm text-muted-foreground">{ko.demo.review.drugCandidateEmpty}</p>
                  )}
                </dd>
                {!isEditing && canEdit && (
                  <div className="mt-2 flex gap-2">
                    {needs && (
                      <Button size="sm" variant="outline" onClick={() => setChecked((s) => new Set(s).add(path))}>
                        {ko.demo.review.confirmField}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing({ path, input: edits[path] ?? (value ?? ""), error: false })}
                    >
                      {ko.demo.review.editField}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </dl>

        {t.itemKey === "lines" && unit !== "doc" && (
          <label className="flex flex-col gap-1">
            <span className="font-semibold">{ko.demo.review.lineChoice.label}</span>
            <select
              className="rounded-md border px-3 py-2"
              value={lineChoices[index] ?? ""}
              onChange={(e) => setLineChoices({ ...lineChoices, [index]: (e.target.value || null) as LineChoice })}
            >
              <option value="">{ko.demo.review.lineChoice.none}</option>
              <option value="test">{ko.demo.review.lineChoice.test}</option>
              <option value="surgery">{ko.demo.review.lineChoice.surgery}</option>
            </select>
          </label>
        )}

        {unit === "doc" && (
          <label className="flex flex-col gap-1" data-testid="department">
            <span className="font-semibold">
              {ko.demo.review.department.label}
              {department.estimated && <span className="ml-2 rounded bg-secondary px-2 text-sm">{ko.demo.review.department.estimated}</span>}
            </span>
            <select
              className="rounded-md border px-3 py-2"
              value={department.code ?? ""}
              disabled={!canEdit}
              onChange={(e) => setDeptChoice(e.target.value || null)}
            >
              <option value="">{ko.demo.review.department.unclassified}</option>
              {DEPARTMENTS.filter((d) => d.active).map((d) => (
                <option key={d.code} value={d.code}>
                  {d.parent ? `· ${d.name}` : d.name}
                </option>
              ))}
            </select>
            {department.estimated && <span className="text-sm text-muted-foreground">{ko.demo.review.department.estimatedHelp}</span>}
            <span className="text-sm text-muted-foreground">
              {ko.demo.review.department.draftNote} ({DEPARTMENT_TABLE_STATUS})
              {department.code ? ` · ${departmentByCode(department.code)?.name ?? ""}` : ""}
            </span>
          </label>
        )}

        <Button disabled={!canEdit || !canConfirm || confirmed.has(unit) || dupState === "showing"} onClick={confirmCurrent}>
          {confirmLabel}
        </Button>
        {!canConfirm && <p className="text-destructive">{ko.demo.review.confirmItemDisabled}</p>}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          {ko.demo.review.prev}
        </Button>
        <Button variant="outline" disabled={index === units.length - 1} onClick={() => setIndex(index + 1)}>
          {ko.demo.review.next}
        </Button>
      </div>

      {allDone && plan.conflicts.length > 0 && (
        <section aria-labelledby="conflicts" className="flex flex-col gap-3 rounded-lg border-2 border-destructive p-4" data-testid="conflicts">
          <h2 id="conflicts" className="font-semibold">
            {ko.demo.review.conflicts.title}
          </h2>
          <p>{ko.demo.review.conflicts.body}</p>
          {plan.conflicts.map((c) => (
            <div key={c.item_index} className="flex flex-col gap-2 rounded-lg border p-3">
              <p className="font-semibold">{c.drug_name_raw}</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-muted-foreground">{ko.demo.review.conflicts.existing}</p>
                  <p>{ko.demo.schedule.dose(c.existing.dose_per_time, c.existing.dose_unit, c.existing.times_per_day)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">{ko.demo.review.conflicts.incoming}</p>
                  <p>{ko.demo.schedule.dose(c.incoming.dose_per_time, c.incoming.dose_unit, c.incoming.times_per_day)}</p>
                </div>
              </div>
              {(["use_existing", "use_new", "separate"] as const).map((d) => (
                <Button key={d} variant="outline" onClick={() => setDecisions({ ...decisions, [c.item_index]: d })}>
                  {d === "use_existing"
                    ? ko.demo.review.conflicts.useExisting
                    : d === "use_new"
                      ? ko.demo.review.conflicts.useNew
                      : ko.demo.review.conflicts.separate}
                </Button>
              ))}
            </div>
          ))}
        </section>
      )}
      {plan.self_report_same_name.length > 0 && <p>{ko.demo.review.selfReportSameName(plan.self_report_same_name.join(", "))}</p>}

      {allDone && save && (
        <div className="flex flex-col gap-2">
          {plan.errors.map((e) => (
            <p key={e} role="alert" className="text-destructive">
              {ko.demo.review.errors[e]}
            </p>
          ))}
          <Button
            size="lg"
            disabled={!canEdit || status.kind === "saving" || plan.conflicts.length > 0 || plan.errors.length > 0}
            onClick={submit}
          >
            {status.kind === "saving" ? ko.demo.review.saving : ko.demo.review.save}
          </Button>
        </div>
      )}
      {save && !allDone && <p className="text-muted-foreground">{ko.demo.review.saveNeedsAll}</p>}
      {status.kind === "error" && (
        <p role="alert" className="text-destructive">
          {ko.demo.review.errors[status.code] ?? ko.demo.review.errors.invalid}
        </p>
      )}
      <p className="text-muted-foreground">{ko.demo.review.unconfirmedNote}</p>

      {overlay && <PageOverlay page={overlayPage} pageNo={overlay.page} onClose={closeOverlay} />}
    </>
  );
}
