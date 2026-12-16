import Link from "next/link";
import type { Metadata } from "next";
import { Activity, ChevronDown, ClipboardList, HeartPulse, Pill, ShieldAlert, Users, Wine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { START_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";
import { examplePatient as patient } from "@/lib/data/example-patient";

export const metadata: Metadata = { title: "건강내비 사용설명서", robots: { index: false, follow: false } };

const t = ko.guide;
const steps = Object.values(t.steps);
const sections = [
  { key: "medical", icon: HeartPulse },
  { key: "surgery", icon: ClipboardList },
  { key: "medication", icon: Pill },
  { key: "allergy", icon: ShieldAlert },
  { key: "family", icon: Users },
  { key: "social", icon: Wine },
] as const;

export default function GuidePage() {
  return (
    <div className="min-h-dvh bg-[#f4f6f2]">
      <header className="border-b border-primary/15 bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 sm:px-8">
          <p className="flex items-center gap-2 font-bold text-primary">
            <Activity className="size-5" aria-hidden="true" />{ko.appName}
          </p>
          <p className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground">{t.fixture}</p>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
        <div className="rounded-3xl bg-[#103c35] px-6 py-7 text-white sm:px-8 sm:py-9">
          <h1 className="text-3xl font-bold sm:text-4xl">{t.headline}</h1>
          <p className="mt-3 max-w-2xl text-[#d1e8dd]">{t.intro}</p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Button asChild variant="secondary"><Link href={START_PATH}>{t.start}</Link></Button>
            <a href="#example-history" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t.jumpTo}</a>
          </div>
        </div>

        <section aria-labelledby="guide-steps" className="my-8">
          <h2 id="guide-steps" className="mb-4 text-2xl font-bold">{t.stepsTitle}</h2>
          <ol className="grid gap-3">
            {steps.map((step, i) => (
              <li key={step.title}>
                <details open={i === 0} className="group rounded-2xl border border-primary/15 bg-card px-4 py-2 sm:px-5">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground">{i + 1}</span>
                    <span>{step.title}</span>
                    <ChevronDown aria-hidden="true" className="ml-auto size-5 shrink-0 group-open:rotate-180" />
                  </summary>
                  <p className="pb-3 pt-1">{step.how}</p>
                  <p className="mb-3 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground">{step.example}</p>
                </details>
              </li>
            ))}
          </ol>
        </section>

        <section id="example-history" aria-labelledby="example-title" className="scroll-mt-6">
          <div className="mb-4">
            <h2 id="example-title" className="text-2xl font-bold">{t.savedExample}</h2>
            <p className="mt-1 font-semibold">{patient.name} · {t.age(patient.age)} · {patient.sex}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t.exampleHint}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sections.map(({ key, icon: Icon }) => (
              <section key={key} aria-labelledby={key} className="rounded-2xl border border-primary/15 bg-card p-5 shadow-sm">
                <h2 id={key} className="mb-3 flex items-center gap-2 text-lg font-bold">
                  <span className="grid size-9 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  {t.sections[key]}
                </h2>
                <dl className="divide-y divide-primary/15">
                  {patient.histories[key].map(({ label, detail }) => (
                    <div key={label} className="py-2.5">
                      <dt className="font-semibold">{label}</dt>
                      <dd className="mt-1 text-sm text-muted-foreground">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </section>
          ))}
        </div>
        </section>
      </main>
    </div>
  );
}
