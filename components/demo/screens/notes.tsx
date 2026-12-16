// [MVP 전용 — 0b B-0에서 삭제] SCR-12 증상 메모(F-02), SCR-13 자가 보고(알레르기·과거력, F-04 D블록).
// 증상으로 질환을 추정하거나 진료과를 추천하는 문구를 두지 않는다(F-02 금지 사항, AC-F02-3).
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, SelfReport, SelfReportCategory, Symptom } from "@/lib/data/types";
import { Empty, Notice, PageTitle, Section, ViewOnlyHint } from "../ui";

const field = "h-12 rounded-lg border border-input bg-background px-3 text-base";

type FormAction = (formData: FormData) => Promise<void>;

/** "요약 카드에 포함" 켜고 끄기(F-02-R2). 자바스크립트 없이 동작하는 폼. */
function CardToggle({ profileId, id, include, canEdit, action, testId }: { profileId: string; id: string; include: boolean; canEdit: boolean; action?: FormAction; testId: string }) {
  if (!action || !canEdit) return null;
  return (
    <form action={action} data-testid={testId}>
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="include" value={include ? "0" : "1"} />
      <Button type="submit" size="sm" variant="outline">
        {include ? ko.demo.symptoms.takeOutOfCard : ko.demo.symptoms.putInCard}
      </Button>
    </form>
  );
}

type SymptomsProps = {
  selected: AccessibleProfile;
  symptoms: Symptom[];
  today: string;
  notice: string | null;
  addSymptom: FormAction;
  /** 카드 포함 바꾸기. 넘기지 않으면 버튼이 없다. */
  toggleInCard?: FormAction;
};

export function SymptomsScreen({ selected, symptoms, today, notice, addSymptom, toggleInCard }: SymptomsProps) {
  const canEdit = selected.can_edit;
  const t = ko.demo.symptoms;
  return (
    <>
      <PageTitle title={`${t.title} · ${selected.profile.display_name}`} back="/home" />
      <Notice message={notice} />
      <ViewOnlyHint canEdit={canEdit} />

      <form action={addSymptom} className="flex flex-col gap-3 rounded-lg border p-4">
        <input type="hidden" name="profileId" value={selected.profile.id} />
        <fieldset disabled={!canEdit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            {t.bodyPart}
            {/* 부위: 선택 목록 + 자유 입력(F-02-R1) */}
            <input name="body_part" required maxLength={40} list="body-parts" className={field} aria-describedby="body-part-hint" />
            <span id="body-part-hint" className="text-sm text-muted-foreground">
              {t.bodyPartHint}
            </span>
          </label>
          <datalist id="body-parts">
            {t.bodyParts.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <label className="flex flex-col gap-1">
            {t.severity}
            <select name="severity" defaultValue="3" className={field}>
              {Array.from({ length: 11 }, (_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t.startedOn}
            <input name="started_on" type="date" defaultValue={today} max={today} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            {t.note} ({t.noteLimit})
            <textarea name="note" maxLength={1000} rows={3} className="rounded-lg border border-input p-3 text-base" />
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input name="include_in_card" type="checkbox" className="size-6" />
            {t.includeInCard}
          </label>
          <Button type="submit">{t.save}</Button>
        </fieldset>
      </form>

      <Section id="symptom-list" title={t.list}>
        {symptoms.length === 0 ? (
          <Empty>{t.empty}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {symptoms.map((s) => (
              <li key={s.id} className="flex flex-col gap-1 rounded-lg border p-3" data-testid="symptom">
                <p className="font-semibold">
                  {s.body_part} · {t.severityValue(s.severity)} · {s.include_in_card ? t.inCard : t.notInCard}
                </p>
                {s.note && <p className="whitespace-pre-wrap">{s.note}</p>}
                <p className="text-muted-foreground">{s.started_on}</p>
                <CardToggle profileId={selected.profile.id} id={s.id} include={s.include_in_card} canEdit={canEdit} action={toggleInCard} testId="symptom-toggle" />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

const CATEGORIES: SelfReportCategory[] = ["allergy", "past_history", "surgery_history", "other"];

type SelfReportsProps = {
  selected: AccessibleProfile;
  reports: SelfReport[];
  notice?: string | null;
  addReport?: FormAction;
  toggleInCard?: FormAction;
};

export function SelfReportsScreen({ selected, reports, notice = null, addReport, toggleInCard }: SelfReportsProps) {
  const canEdit = selected.can_edit;
  const t = ko.demo.selfReports;
  return (
    <>
      <PageTitle title={`${t.title} · ${selected.profile.display_name}`} back="/home" />
      <Notice message={notice} />
      <p>{t.intro}</p>
      <ViewOnlyHint canEdit={canEdit} />

      {addReport && (
        <form action={addReport} className="flex flex-col gap-3 rounded-lg border p-4">
          <input type="hidden" name="profileId" value={selected.profile.id} />
          <fieldset disabled={!canEdit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              {t.category}
              <select name="category" defaultValue="allergy" className={field}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t.categories[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              {t.content}
              <textarea name="content" required maxLength={500} rows={2} className="rounded-lg border border-input p-3 text-base" />
            </label>
            <label className="flex min-h-12 items-center gap-3">
              <input name="include_in_card" type="checkbox" className="size-6" />
              {t.includeInCard}
            </label>
            <Button type="submit">{t.save}</Button>
          </fieldset>
        </form>
      )}

      <Section id="self-report-list" title={t.list}>
        {reports.length === 0 ? (
          <Empty>{t.empty}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 rounded-lg border p-3" data-testid="self-report">
                <p className="font-semibold">
                  {t.categories[r.category]} · {r.include_in_card ? t.inCard : ko.demo.symptoms.notInCard}
                </p>
                <p>{r.content}</p>
                <p className="text-muted-foreground">{r.reported_at.slice(0, 10)}</p>
                <CardToggle profileId={selected.profile.id} id={r.id} include={r.include_in_card} canEdit={canEdit} action={toggleInCard} testId="self-report-toggle" />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
