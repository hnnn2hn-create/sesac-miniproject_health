// [MVP 전용 — 0b B-0에서 삭제] SCR-10 오늘의 복약(WF-5)과 SCR-11 복약 일정.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, Medication, MedicationDetail } from "@/lib/data/types";
import { kstTime } from "@/lib/date/kst";
import { Card, Empty, Notice, PageTitle, Section, SoonButton, ViewOnlyHint } from "../ui";

type Action = (formData: FormData) => Promise<void>;

type MedsProps = {
  selected: AccessibleProfile;
  today: string;
  doses: DoseWithLog[];
  medications: Medication[];
  notice: string | null;
  checkDose: Action;
  cancelDose: Action;
};

export function MedsScreen({ selected, today, doses, medications, notice, checkDose, cancelDose }: MedsProps) {
  const canEdit = selected.can_edit;
  return (
    <>
      <PageTitle title={`${ko.demo.meds.title} · ${selected.profile.display_name} · ${today.slice(5)}`} />
      <Notice message={notice} />
      <ViewOnlyHint canEdit={canEdit} />

      {doses.length === 0 ? (
        <Empty>{ko.demo.home.noDoses}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {doses.map(({ dose, medication, log }) => (
            <li key={dose.id} className="flex flex-col gap-2 rounded-lg border p-4">
              <p className="font-semibold">
                {kstTime(dose.scheduled_at)} {medication.drug_name_raw} {medication.dose_per_time}
                {medication.dose_unit}
              </p>
              {log ? (
                <>
                  <p className="text-primary">{ko.demo.dose.checkedBy(log.checked_by_name, kstTime(log.taken_at))}</p>
                  <form action={cancelDose}>
                    <input type="hidden" name="logId" value={log.id} />
                    <input type="hidden" name="back" value="/meds" />
                    <Button type="submit" variant="outline" disabled={!canEdit}>
                      {ko.demo.dose.cancel}
                    </Button>
                  </form>
                </>
              ) : (
                <form action={checkDose}>
                  <input type="hidden" name="doseId" value={dose.id} />
                  <input type="hidden" name="back" value="/meds" />
                  <Button type="submit" disabled={!canEdit}>
                    {ko.demo.dose.check}
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <Section id="meds-list" title={ko.demo.meds.list}>
        {medications.length === 0 ? (
          <Empty>{ko.demo.meds.empty}</Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {medications.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                <span>
                  <span className="block font-semibold">{m.drug_name_raw}</span>
                  <span className="text-muted-foreground">
                    {m.status === "active" ? ko.demo.meds.until(m.expected_end_date) : ko.demo.meds.ended}
                  </span>
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/meds/${encodeURIComponent(m.id)}`}>{ko.demo.meds.schedule}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.meds.recheck} />
        <SoonButton label={ko.demo.meds.addOwn} />
      </div>
    </>
  );
}

export function MedScheduleScreen({ detail }: { detail: MedicationDetail | null }) {
  if (!detail) {
    return (
      <>
        <PageTitle title={ko.demo.schedule.title} back="/meds" />
        <Empty>{ko.demo.schedule.notFound}</Empty>
      </>
    );
  }
  const m = detail.medication;
  return (
    <>
      <PageTitle title={ko.demo.schedule.title} back="/meds" />
      <Card>
        <p className="text-lg font-semibold">{m.drug_name_raw}</p>
        <p>{ko.demo.schedule.dose(m.dose_per_time, m.dose_unit, m.times_per_day)}</p>
        <p>{m.instructions_raw}</p>
        <p className="text-muted-foreground">{ko.demo.schedule.period(m.course_start, m.expected_end_date)}</p>
      </Card>
      <Section id="schedule-times" title={ko.demo.schedule.times}>
        <ul className="flex flex-wrap gap-2">
          {detail.schedules.map((s) => (
            <li key={s.id} className="rounded-lg border px-4 py-2 font-semibold">
              {s.time_of_day}
            </li>
          ))}
        </ul>
      </Section>
      <ViewOnlyHint canEdit={detail.can_edit} />
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.schedule.adjust} />
        <SoonButton label={ko.demo.schedule.stop} />
      </div>
    </>
  );
}
