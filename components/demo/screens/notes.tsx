// [MVP 전용 — 0b B-0에서 삭제] SCR-12 증상 메모, SCR-13 자가 보고(알레르기·과거력).
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, SelfReport, Symptom } from "@/lib/data/types";
import { Empty, Notice, PageTitle, Section, SoonButton, ViewOnlyHint } from "../ui";

const field = "h-12 rounded-lg border border-input bg-background px-3 text-base";

type SymptomsProps = {
  selected: AccessibleProfile;
  symptoms: Symptom[];
  today: string;
  notice: string | null;
  addSymptom: (formData: FormData) => Promise<void>;
};

export function SymptomsScreen({ selected, symptoms, today, notice, addSymptom }: SymptomsProps) {
  const canEdit = selected.can_edit;
  return (
    <>
      <PageTitle title={`${ko.demo.symptoms.title} · ${selected.profile.display_name}`} back="/home" />
      <Notice message={notice} />
      <ViewOnlyHint canEdit={canEdit} />

      <form action={addSymptom} className="flex flex-col gap-3 rounded-lg border p-4">
        <fieldset disabled={!canEdit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            {ko.demo.symptoms.bodyPart}
            <input name="body_part" required maxLength={40} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            {ko.demo.symptoms.severity}
            <select name="severity" defaultValue="3" className={field}>
              {Array.from({ length: 11 }, (_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {ko.demo.symptoms.startedOn}
            <input name="started_on" type="date" defaultValue={today} max={today} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            {ko.demo.symptoms.note}
            <textarea name="note" maxLength={500} rows={3} className="rounded-lg border border-input p-3 text-base" />
          </label>
          <label className="flex min-h-12 items-center gap-3">
            <input name="include_in_card" type="checkbox" className="size-6" />
            {ko.demo.symptoms.includeInCard}
          </label>
          <Button type="submit">{ko.demo.symptoms.save}</Button>
        </fieldset>
      </form>

      <Section id="symptom-list" title={ko.demo.symptoms.list}>
        {symptoms.length === 0 ? (
          <Empty>{ko.demo.symptoms.empty}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {symptoms.map((s) => (
              <li key={s.id} className="rounded-lg border p-3">
                <p className="font-semibold">
                  {s.body_part} · {ko.demo.symptoms.severityValue(s.severity)}
                  {s.include_in_card ? ` · ${ko.demo.symptoms.inCard}` : ""}
                </p>
                {s.note && <p>{s.note}</p>}
                <p className="text-muted-foreground">{s.started_on}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

export function SelfReportsScreen({ selected, reports }: { selected: AccessibleProfile; reports: SelfReport[] }) {
  return (
    <>
      <PageTitle title={`${ko.demo.selfReports.title} · ${selected.profile.display_name}`} back="/home" />
      <p>{ko.demo.selfReports.intro}</p>
      {reports.length === 0 ? (
        <Empty>{ko.demo.selfReports.empty}</Empty>
      ) : (
        <ul className="flex flex-col gap-2">
          {reports.map((r) => (
            <li key={r.id} className="rounded-lg border p-3">
              <p className="font-semibold">
                {ko.demo.selfReports.categories[r.category]}
                {r.include_in_card ? ` · ${ko.demo.selfReports.inCard}` : ""}
              </p>
              <p>{r.content}</p>
              <p className="text-muted-foreground">{r.reported_at.slice(0, 10)}</p>
            </li>
          ))}
        </ul>
      )}
      <SoonButton label={ko.demo.selfReports.add} />
    </>
  );
}
