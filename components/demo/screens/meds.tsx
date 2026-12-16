// [MVP 전용 — 0b B-0에서 삭제] SCR-10 오늘의 복약(WF-5)과 SCR-11 복약 일정.
import { DoseCheckButton } from "../dose-check-button";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, Medication, MedicationDetail, ProfileMember } from "@/lib/data/types";
import { kstDate, kstTime } from "@/lib/date/kst";
import {
  canCancelLog,
  doseState,
  isCheckOpen,
  recheckReason,
  type DoseState,
  type PlannedDose,
  type ScheduleStage,
} from "@/lib/meds/doses";
import { MAX_TIMES_PER_DAY, type ParsedRegimen } from "@/lib/meds/regimen";
import { Card, Empty, Notice, PageTitle, Section, SoonButton, ViewOnlyHint } from "../ui";

type Action = (formData: FormData) => Promise<void>;

type MedsProps = {
  selected: AccessibleProfile;
  today: string;
  /** 화면을 만든 시각(ISO). 놓침·체크 가능·취소 가능 판정에 쓴다. */
  now: string;
  /** 지금 사용자(체크한 본인만 취소 버튼). */
  userId: string;
  doses: DoseWithLog[];
  medications: Medication[];
  notice: string | null;
  checkDose: Action;
  cancelDose: Action;
  /** 재확인 답하기(예·아니오, F-05-R4·R7). */
  answerRecheck: Action;
  /** 약별 일정 단계(미리보기 확인 전·PRN 표시). 없으면 표시하지 않는다. */
  stages?: Record<string, ScheduleStage>;
};

const STATE_CLASS: Record<DoseState, string> = {
  done: "text-primary",
  missed: "font-semibold text-destructive",
  scheduled: "text-muted-foreground",
};

export function MedsScreen({
  selected,
  today,
  now,
  userId,
  doses,
  medications,
  notice,
  checkDose,
  cancelDose,
  answerRecheck,
  stages = {},
}: MedsProps) {
  const canEdit = selected.can_edit;
  const at = new Date(now);
  // F-05-R4·R7: 저장된 status를 기다리지 않고 오늘(KST)과 날짜로 판정한다.
  const rechecks = medications.flatMap((med) => {
    const reason = recheckReason(med, today);
    return reason ? [{ med, reason }] : [];
  });
  return (
    <>
      <PageTitle title={`${ko.demo.meds.title} · ${selected.profile.display_name} · ${today.slice(5)}`} />
      <Notice message={notice} />
      <ViewOnlyHint canEdit={canEdit} />
      <p className="text-sm text-muted-foreground">{ko.demo.dose.polling}</p>

      {doses.length === 0 ? (
        <Empty>{ko.demo.home.noDoses}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {doses.map(({ dose, medication, log }) => {
            // F-05-R6: 놓침 = 예정 + 2시간이 지나도 취소되지 않은 체크가 없음(조회 때 계산)
            const state = doseState(dose.scheduled_at, log !== null, at);
            const open = isCheckOpen(dose.scheduled_at, at);
            return (
              <li key={dose.id} className="flex flex-col gap-2 rounded-lg border p-4" data-dose-state={state}>
                <p className="font-semibold">
                  {kstTime(dose.scheduled_at)} {medication.drug_name_raw} {medication.dose_per_time}
                  {medication.dose_unit}
                  <span className={`ml-2 ${STATE_CLASS[state]}`}>· {ko.demo.dose[state]}</span>
                </p>
                {log ? (
                  <>
                    <p className="text-primary">{ko.demo.dose.checkedBy(log.checked_by_name, kstTime(log.taken_at))}</p>
                    {canEdit && canCancelLog(log, userId, at) && (
                      <form action={cancelDose}>
                        <input type="hidden" name="logId" value={log.id} />
                        <input type="hidden" name="back" value="/meds" />
                        <Button type="submit" variant="outline">
                          {ko.demo.dose.cancel}
                        </Button>
                      </form>
                    )}
                  </>
                ) : (
                  <form action={checkDose} className="flex flex-col gap-1">
                    <input type="hidden" name="doseId" value={dose.id} />
                    <input type="hidden" name="back" value="/meds" />
                    <DoseCheckButton disabled={!canEdit || !open} />
                    {!open && <span className="text-sm text-muted-foreground">{ko.demo.dose.notYet}</span>}
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rechecks.length > 0 && (
        <Section id="meds-recheck" title={ko.demo.meds.recheckTitle}>
          <ul className="flex flex-col gap-2">
            {rechecks.map(({ med, reason }) => (
              <li key={med.id} className="flex flex-col gap-2 rounded-lg border border-primary p-3">
                <span className="font-semibold">{med.drug_name_raw}</span>
                <span>{reason === "past_end" ? ko.demo.meds.recheckPastEnd(med.expected_end_date) : ko.demo.meds.recheckPeriodic}</span>
                <form action={answerRecheck} className="flex flex-wrap gap-2">
                  <input type="hidden" name="medicationId" value={med.id} />
                  <Button type="submit" name="answer" value="yes" disabled={!canEdit}>
                    {ko.demo.meds.recheckYes}
                  </Button>
                  <Button type="submit" name="answer" value="no" variant="outline" disabled={!canEdit}>
                    {ko.demo.meds.recheckNo}
                  </Button>
                </form>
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
                    {m.status === "active" || m.status === "unknown"
                      ? recheckReason(m, today) === "past_end"
                        ? ko.demo.meds.pastEnd
                        : ko.demo.meds.until(m.expected_end_date)
                      : ko.demo.meds.ended}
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
        <SoonButton label={ko.demo.meds.addOwn} />
      </div>
    </>
  );
}

/** [MVP 전용] 시연: 이 프로필에 권한이 있는 사람 중 "지금 사용하는 사람" 고르기(로그인 화면 아님, 브라우저마다 쿠키로 기억). */
export function ActingUserSwitch({ members, userId, action }: { members: ProfileMember[]; userId: string; action: Action }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2 text-sm">
      <span>{ko.demo.actingUser}</span>
      {members.map((m) => (
        <form key={m.user_id} action={action}>
          <input type="hidden" name="userId" value={m.user_id} />
          <input type="hidden" name="back" value="/meds" />
          <Button
            type="submit"
            size="sm"
            variant={m.user_id === userId ? "default" : "outline"}
            aria-current={m.user_id === userId ? "true" : undefined}
          >
            {m.display_name}({m.can_edit ? ko.demo.canEdit : ko.demo.viewOnly})
          </Button>
        </form>
      ))}
    </div>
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
  /** 복용 그만두기(AC-F05-12). */
  stop: Action;
};

export function MedScheduleScreen({ detail, preview, stage, planned, notice, setSchedule, logPrn, stop }: ScheduleProps) {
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

      {stage === "pending" && preview.kind !== "prn" && (
        <Section id="schedule-preview" title={s.previewTitle}>
          {preview.kind === "scheduled" ? (
            <>
              <p>{s.previewIntro}</p>
              <p className="text-muted-foreground">
                {preview.times_from === "instructions" && m.instructions_raw ? (
                  <>
                    {s.fromInstructions}
                    <span className="block">{ko.demo.review.original} · <q>{m.instructions_raw}</q></span>
                  </>
                ) : s.fromDefault}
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

      {(m.status === "active" || m.status === "unknown") && (
        <Section id="schedule-stop" title={s.stop}>
          <p className="text-muted-foreground">{s.stopHint}</p>
          <form action={stop}>
            <input type="hidden" name="medicationId" value={m.id} />
            <Button type="submit" variant="outline" disabled={!detail.can_edit}>
              {s.stop}
            </Button>
          </form>
        </Section>
      )}
    </>
  );
}
