import type { Metadata } from "next";
import { Activity, ClipboardList, HeartPulse, Pill, ShieldAlert, Users, Wine } from "lucide-react";
import { ko } from "@/lib/copy/ko";
import { presentationPatient as patient } from "@/lib/data/presentation-patient";

export const metadata: Metadata = { title: "내 건강 기록 · 발표용 가상 프로필", robots: { index: false, follow: false } };

const t = ko.presentation;
const sections = [
  { key: "medical", icon: HeartPulse },
  { key: "surgery", icon: ClipboardList },
  { key: "medication", icon: Pill },
  { key: "allergy", icon: ShieldAlert },
  { key: "family", icon: Users },
  { key: "social", icon: Wine },
] as const;

export default function PresentationPage() {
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
        <div className="mb-6 rounded-3xl bg-[#103c35] px-6 py-7 text-white sm:px-8 sm:py-9">
          <h1 className="text-3xl font-bold sm:text-4xl">{ko.home.title}</h1>
          <p className="mt-3 text-lg text-[#d1e8dd]">{patient.name} · {t.age(patient.age)} · {patient.sex}</p>
          <p className="mt-3 text-sm text-[#d1e8dd]">{t.context}</p>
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
      </main>
    </div>
  );
}
