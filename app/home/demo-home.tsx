// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 홈(ACC-7). 전 화면 뼈대는 UI-2에서 만든다.
// 데이터는 저장소 인터페이스로만 읽는다(lib/data).
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import { getRepository } from "@/lib/data";
import { kstDate, kstTime } from "@/lib/date/kst";
import { DemoStoreMissingError } from "@/lib/demo/store-file";

export async function DemoHome({ profileId }: { profileId?: string }) {
  let repo;
  try {
    repo = getRepository();
  } catch (e) {
    if (e instanceof DemoStoreMissingError) {
      return (
        <main className="mx-auto max-w-lg px-5 py-10">
          <p role="alert" className="rounded-lg bg-warning p-4 text-warning-foreground">
            {ko.demo.missingStore}
          </p>
        </main>
      );
    }
    throw e;
  }

  const me = await repo.getCurrentUser();
  const profiles = await repo.listProfiles();
  const selected = profiles.find((p) => p.profile.id === profileId) ?? profiles[0];
  const today = kstDate(new Date());
  const [doses, records, symptoms] = selected
    ? await Promise.all([
        repo.listDosesOn(selected.profile.id, today),
        repo.listRecords(selected.profile.id),
        repo.listSymptoms(selected.profile.id),
      ])
    : [[], [], []];

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 py-6">
      <p className="rounded-lg bg-secondary px-4 py-2 text-secondary-foreground">{ko.demo.banner}</p>
      <h1 className="text-2xl font-bold">{ko.demo.greeting(me.display_name)}</h1>

      <section aria-labelledby="profiles" className="flex flex-col gap-3">
        <h2 id="profiles" className="text-lg font-semibold">
          {ko.demo.profiles}
        </h2>
        <div className="flex flex-wrap gap-2">
          {profiles.map((p) => {
            const active = p.profile.id === selected?.profile.id;
            const label = p.is_self ? `${p.profile.display_name}(${ko.demo.self})` : `${p.profile.display_name}(${p.relation_label ?? ""})`;
            return (
              <Button key={p.profile.id} asChild variant={active ? "default" : "outline"}>
                <Link href={`/home?profile=${encodeURIComponent(p.profile.id)}`} aria-current={active ? "page" : undefined}>
                  {label}
                </Link>
              </Button>
            );
          })}
        </div>
        {selected && !selected.is_self && (
          <p className="text-muted-foreground">{selected.can_edit ? ko.demo.canEdit : ko.demo.viewOnly}</p>
        )}
      </section>

      <section aria-labelledby="doses" className="flex flex-col gap-3">
        <h2 id="doses" className="text-lg font-semibold">
          {ko.demo.todayDoses}
        </h2>
        {doses.length === 0 ? (
          <p className="text-muted-foreground">{ko.demo.noDoses}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {doses.map(({ dose, medication, log }) => (
              <li key={dose.id} className="rounded-lg border p-4">
                <p className="font-semibold">
                  {kstTime(dose.scheduled_at)} · {medication.drug_name_raw}
                </p>
                <p className={log ? "text-primary" : "text-muted-foreground"}>
                  {log ? ko.demo.checkedBy(log.checked_by_name, kstTime(log.taken_at)) : ko.demo.notChecked}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="records" className="flex flex-col gap-3">
        <h2 id="records" className="text-lg font-semibold">
          {ko.demo.records}
        </h2>
        {records.length === 0 ? (
          <p className="text-muted-foreground">{ko.demo.noRecords}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {records.map((r) => (
              <li key={r.id} className="rounded-lg border p-4">
                <p className="font-semibold">{r.title}</p>
                <p className="text-muted-foreground">
                  {r.occurred_on} · {r.institution_name}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="symptoms" className="flex flex-col gap-3">
        <h2 id="symptoms" className="text-lg font-semibold">
          {ko.demo.symptoms}
        </h2>
        {symptoms.length === 0 ? (
          <p className="text-muted-foreground">{ko.demo.noSymptoms}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {symptoms.map((s) => (
              <li key={s.id} className="rounded-lg border p-4">
                <p className="font-semibold">
                  {s.body_part} · {ko.demo.severity(s.severity)}
                  {s.include_in_card ? ` · ${ko.demo.inCard}` : ""}
                </p>
                <p>{s.note}</p>
                <p className="text-muted-foreground">{s.started_on}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
