// [MVP 전용 — 0b B-0에서 삭제] SCR-10 오늘의 복약(WF-5)과 SCR-11 복약 일정.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, Medication, MedicationDetail } from "@/lib/data/types";
import { kstDate, kstTime } from "@/lib/date/kst";
import { recheckReason, type PlannedDose, type ScheduleStage } from "@/lib/meds/doses";
import { MAX_TIMES_PER_DAY, type ParsedRegimen } from "@/lib/meds/regimen";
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
  /** 약별 일정 단계(미리보기 확인 전·PRN 표시). 없으면 표시하지 않는다. */
  stages?: Record<string, ScheduleStage>;
};

export function MedsScreen({ selected, today, doses, medications, notice, checkDose, cancelDose, stages = {} }: MedsProps) {
  const canEdit = selected.can_edit;
  // F-05-R4·R7: 저장된 status를 기다리지 않고 오늘(KST)과 날짜로 판정한다. 답하기(예·아니오)는 S4-2.
  const rechecks = medications.flatMap((med) => {
    const reason = recheckReason(med, today);
    return reason ? [{ med, reason }] : [];
  });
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

      {rechecks.length > 0 && (
        <Section id="meds-recheck" title={ko.demo.meds.recheckTitle}>
          <ul className="flex flex-col gap-2">
            {rechecks.map(({ med, reason }) => (
              <li key={med.id} className="flex flex-col gap-1 rounded-lg border border-primary p-3">
                <span className="font-semibold">{med.drug_name_raw}</span>
                <span>{reason === "past_end" ? ko.demo.meds.recheckPastEnd(med.expected_end_date) : ko.demo.meds.recheckPeriodic}</span>
              </li>
            ))}
          </ul>
        </Section>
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
                    {m.status !== "active"
                      ? ko.demo.meds.ended
                      : recheckReason(m, today) === "past_end"
                        ? ko.demo.meds.pastEnd
                        : ko.demo.meds.until(m.expected_end_date)}
                  </span>
                  {stages[m.id] === "pending" && <span className="block font-semibold text-primary">{ko.demo.meds.needsSchedule}</span>}
                  {stages[m.id] === "prn" && <span className="block">{ko.demo.meds.prn}</span>}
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

/** 시각 입력 칸(미리보기 확인·시각 바꾸기 공통). 빈 칸은 저장하지 않는다. */
function TimesForm({
  medicationId,
  times,
  count,
  canEdit,
  submitLabel,
  action,
}: {
  medicationId: string;
  times: readonly string[];
  count: number;
  canEdit: boolean;
  submitLabel: string;
  action: Action;
}) {
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="medicationId" value={medicationId} />
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: count }, (_, i) => (
          <label key={i} className="flex flex-col gap-1 text-sm">
            {ko.demo.schedule.timeLabel(i + 1)}
            <input type="time" name="time" defaultValue={times[i] ?? ""} disabled={!canEdit} className="rounded-lg border px-3 py-2 text-base" />
          </label>
        ))}
      </div>
      <Button type="submit" disabled={!canEdit}>
        {submitLabel}
      </Button>
    </form>
  );
}

type ScheduleProps = {
  detail: MedicationDetail | null;
  /** M-06 파서 결과(서버가 계산). */
  preview: ParsedRegimen | null;
  stage: ScheduleStage | null;
  /** 지금 확인하면 만들어질 dose(미리보기 시각 기준). */
  planned: PlannedDose[];
  notice: string | null;
  setSchedule: Action;
  logPrn: Action;
};

export function MedScheduleScreen({ detail, preview, stage, planned, notice, setSchedule, logPrn }: ScheduleProps) {
  if (!detail || !preview || !stage) {
    return (
      <>
        <PageTitle title={ko.demo.schedule.title} back="/meds" />
        <Empty>{ko.demo.schedule.notFound}</Empty>
      </>
    );
  }
  const m = detail.medication;
  const s = ko.demo.schedule;
  return (
    <>
      <PageTitle title={ko.demo.schedule.title} back="/meds" />
      <Notice message={notice} />
      <Card>
        <p className="text-lg font-semibold">{m.drug_name_raw}</p>
        <p>{s.dose(m.dose_per_time, m.dose_unit, m.times_per_day)}</p>
        <p>{m.instructions_raw}</p>
        <p className="text-muted-foreground">{s.period(m.course_start, m.expected_end_date)}</p>
      </Card>
      <ViewOnlyHint canEdit={detail.can_edit} />

      {stage === "closed" && <Empty>{s.closed}</Empty>}

      {stage === "pending" && preview.kind === "prn" && (
        <Section id="schedule-preview" title={s.previewTitle}>
          <p>{s.prnIntro}</p>
          <form action={setSchedule}>
            <input type="hidden" name="medicationId" value={m.id} />
            <Button type="submit" disabled={!detail.can_edit}>
              {s.prnConfirm}
            </Button>
          </form>
        </Section>
      )}

      {stage === "pending" && preview.kind !== "prn" && (
        <Section id="schedule-preview" title={s.previewTitle}>
          {preview.kind === "scheduled" ? (
            <>
              <p>{s.previewIntro}</p>
              <p className="text-muted-foreground">
                {preview.times_from === "instructions" && m.instructions_raw ? s.fromInstructions(m.instructions_raw) : s.fromDefault}
              </p>
              {planned.length > 0 && <p>{s.willCreate(planned.length, planned[0].date)}</p>}
            </>
          ) : (
            <p>{s.manual[preview.reason]}</p>
          )}
          <TimesForm
            medicationId={m.id}
            times={preview.kind === "scheduled" ? preview.times : []}
            count={preview.kind === "scheduled" ? preview.times.length : Math.min(Math.max(preview.times_per_day ?? 1, 1), MAX_TIMES_PER_DAY)}
            canEdit={detail.can_edit}
            submitLabel={s.confirm}
            action={setSchedule}
          />
        </Section>
      )}

      {stage === "scheduled" && (
        <Section id="schedule-times" title={s.times}>
          <ul className="flex flex-wrap gap-2">
            {detail.schedules.map((sch) => (
              <li key={sch.id} className="rounded-lg border px-4 py-2 font-semibold">
                {sch.time_of_day}
              </li>
            ))}
          </ul>
          <p className="font-semibold">{s.adjust}</p>
          <TimesForm
            medicationId={m.id}
            times={detail.schedules.map((sch) => sch.time_of_day)}
            count={Math.min(detail.schedules.length + 1, MAX_TIMES_PER_DAY)}
            canEdit={detail.can_edit && m.status === "active"}
            submitLabel={s.save}
            action={setSchedule}
          />
        </Section>
      )}

      {stage === "prn" && (
        <Section id="schedule-prn" title={ko.demo.meds.prn}>
          <p>{s.prnIntro}</p>
          <form action={logPrn}>
            <input type="hidden" name="medicationId" value={m.id} />
            <Button type="submit" disabled={!detail.can_edit}>
              {s.prnLog}
            </Button>
          </form>
          {detail.prn_logs.length > 0 && (
            <>
              <p className="font-semibold">{s.prnLogs}</p>
              <ul className="flex flex-col gap-1">
                {detail.prn_logs.map((l) => (
                  <li key={l.id}>{s.prnLogLine(l.checked_by_name, `${kstDate(new Date(l.taken_at)).slice(5)} ${kstTime(l.taken_at)}`)}</li>
                ))}
              </ul>
            </>
          )}
        </Section>
      )}

      <div className="flex flex-col gap-2">
        <SoonButton label={s.stop} />
      </div>
    </>
  );
}
