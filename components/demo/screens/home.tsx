// [MVP 전용 — 0b B-0에서 삭제] SCR-02 홈(WF-1).
import { ArrowRight, ClipboardList, FileText, ScanLine } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { AccessibleProfile, DoseWithLog, HealthDocument, UserAccount } from "@/lib/data/types";
import { kstTime } from "@/lib/date/kst";
import { Empty, Section } from "../ui";

type Props = {
  me: UserAccount;
  selected: AccessibleProfile;
  doses: {
    dose: Pick<DoseWithLog["dose"], "id" | "scheduled_at">;
    medication: Pick<DoseWithLog["medication"], "drug_name_raw">;
    log: Pick<NonNullable<DoseWithLog["log"]>, "checked_by_name" | "taken_at"> | null;
  }[];
  pendingDocs: Pick<HealthDocument, "id" | "document_type" | "status">[];
  readOnly?: boolean;
};

export function HomeScreen({ me, selected, doses, pendingDocs, readOnly = false }: Props) {
  const unconfirmedDocs = pendingDocs.filter((doc) => doc.status !== "extracting" && doc.status !== "verifying").length;
  const done = doses.filter((dose) => dose.log).length;
  const doseSummary = ko.demo.home.doseSummary(done, doses.length);

  return (
    <>
      <section className="relative isolate grid items-end gap-6 overflow-hidden rounded-3xl bg-[#103c35] px-5 py-7 text-white shadow-sm sm:px-8 sm:py-9 md:grid-cols-[minmax(0,1fr)_minmax(15rem,0.52fr)] md:gap-10">
        <div aria-hidden="true" className="pointer-events-none absolute -top-28 -right-20 -z-10 size-80 rounded-full border-[2.75rem] border-white/[0.07]" />
        <div className="min-w-0">
          <p className="mb-2 font-medium text-[#d1e8dd]">{ko.demo.viewing(selected.profile.display_name)}</p>
          <h1 className="break-words text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{ko.demo.greeting(me.display_name)}</h1>
        </div>
        <div className="rounded-2xl border border-white/25 bg-white/10 p-4">
          <p className="font-semibold">{ko.demo.home.todayDoses}</p>
          <p className="mt-0.5 text-sm text-[#d1e8dd]">{doseSummary}</p>
          {doses.length > 0 && (
            <progress
              aria-label={ko.demo.home.todayDoses}
              value={done}
              max={doses.length}
              className="home-dose-progress mt-3 block h-2 w-full overflow-hidden rounded-full"
            />
          )}
        </div>
      </section>

      {readOnly && <p className="text-sm text-muted-foreground">{ko.home.preparing}</p>}
      {!readOnly && <div className="grid gap-3 min-[420px]:grid-cols-2">
        {selected.can_edit ? (
          <Button asChild className="h-auto min-h-14 justify-start rounded-2xl px-4 py-3 whitespace-normal shadow-sm">
            <Link href="/documents/new">
              <ScanLine aria-hidden="true" className="size-5" />
              {ko.demo.home.takePhoto}
              <ArrowRight aria-hidden="true" className="ml-auto size-4" />
            </Link>
          </Button>
        ) : (
          <Button disabled className="h-auto min-h-14 justify-start rounded-2xl px-4 py-3 whitespace-normal">
            {ko.demo.home.takePhoto}
          </Button>
        )}
        <Button asChild variant="secondary" className="h-auto min-h-14 justify-start rounded-2xl px-4 py-3 whitespace-normal">
          <Link href="/card">
            <FileText aria-hidden="true" className="size-5" />
            {ko.demo.home.card}
            <ArrowRight aria-hidden="true" className="ml-auto size-4" />
          </Link>
        </Button>
      </div>}

      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-2xl border border-primary/15 bg-card p-4 shadow-sm sm:p-5">
          <Section id="home-doses" title={ko.demo.home.todayDoses}>
            {doses.length === 0 ? (
              <Empty>{ko.demo.home.noDoses}</Empty>
            ) : (
              <ul className="divide-y divide-primary/15">
                {doses.map(({ dose, medication, log }) => (
                  <li key={dose.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
                    <span className="rounded-lg bg-secondary px-2 py-0.5 text-sm font-semibold whitespace-nowrap text-secondary-foreground tabular-nums">
                      {kstTime(dose.scheduled_at)}
                    </span>
                    <div className="min-w-0 flex-1 basis-32 break-words">
                      <p className="font-semibold">{medication.drug_name_raw}</p>
                      <p className={log ? "text-sm text-primary" : "text-sm text-muted-foreground"}>
                        {log ? ko.demo.dose.checkedBy(log.checked_by_name, kstTime(log.taken_at)) : ko.demo.dose.notChecked}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!readOnly && <Button asChild variant="outline" className="w-fit">
              <Link href="/meds">{ko.demo.tabs.meds} <ArrowRight aria-hidden="true" className="size-4" /></Link>
            </Button>}
          </Section>
        </div>

        <div className="grid min-w-0 gap-4">
          <div className="rounded-2xl border border-primary/15 bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground">
                <ClipboardList aria-hidden="true" className="size-5" />
              </span>
              <p className="font-semibold">{unconfirmedDocs > 0 ? ko.demo.home.unconfirmedDocs(unconfirmedDocs) : ko.demo.home.noUnconfirmed}</p>
            </div>
            {pendingDocs.length > 0 && (
              <ul className="mt-3 flex flex-col gap-2" data-testid="pending-docs">
                {pendingDocs.map((doc) => (
                  <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{ko.demo.upload.types[doc.document_type]} · {ko.demo.home.pendingStatus[doc.status] ?? doc.status}</span>
                    {!readOnly && <Button asChild size="sm" variant="outline">
                      <Link href={`/documents/${encodeURIComponent(doc.id)}/review`}>{ko.demo.home.openDoc}</Link>
                    </Button>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!readOnly && <div className="rounded-2xl border border-primary/15 bg-card p-4 shadow-sm sm:p-5">
            <Section id="home-more" title={ko.demo.home.more}>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
                  <Link href="/symptoms">{ko.demo.home.symptoms}</Link>
                </Button>
                <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
                  <Link href="/self-reports">{ko.demo.home.selfReports}</Link>
                </Button>
              </div>
            </Section>
          </div>}
        </div>
      </div>
    </>
  );
}
