import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { OriginalPageLinks } from "@/components/demo/page-overlay";
import { isLocalRecordsRequest, listLocalPrescriptions, readLocalPrescription } from "@/lib/data/local-prescriptions";
import { readPrescriptionDrugCatalog } from "@/lib/meds/drug-catalog";
import { LocalEntry, LocalUpload } from "./flow";

export default async function LocalRecordsPage({ searchParams }: {
  searchParams: Promise<{ document?: string; manual?: string }>;
}) {
  if (!isLocalRecordsRequest((await headers()).get("host"))) notFound();
  const { document, manual } = await searchParams;
  const record = typeof document === "string" ? readLocalPrescription(document) : null;
  if (document && !record) notFound();
  if (record && !record.confirmed) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-8">
        <LocalEntry id={record.id} draft={record.draft} manual={manual === "1"} drugCatalog={await readPrescriptionDrugCatalog()} />
      </main>
    );
  }
  const records = listLocalPrescriptions();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8">
      <h1 className="text-2xl font-bold">건강내비 · 내 PC 기록</h1>
      <p>처방전 한 장을 가린 뒤 이 PC의 AI로 읽거나 직접 입력하고 확인하세요. 가족에게 건넬 때는 확정한 기록의 요약 PDF를 내려받으세요.</p>
      <p className="text-sm text-muted-foreground">이 화면은 이 PC를 사용하는 사람이 볼 수 있습니다. 가족에게 공유할 파일은 아래 요약 PDF입니다.</p>
      <section id="timeline" aria-labelledby="local-timeline" className="flex flex-col gap-3">
        <h2 id="local-timeline" className="text-xl font-bold">저장한 처방전</h2>
        {records.length === 0 && <p className="text-muted-foreground">아직 이 PC에 저장한 처방전이 없습니다.</p>}
        <ul className="flex flex-col gap-3">
          {records.map((entry) => {
            const prescription = entry.confirmed?.plan.records.find((row) => row.record_type === "prescription");
            return (
              <li key={entry.id} className="flex flex-col gap-2 rounded-lg border p-4">
                <p className="font-semibold">{prescription
                  ? [prescription.occurred_on, prescription.institution_name, "처방전 확정"].filter(Boolean).join(" · ")
                  : "직접 입력 또는 확인 대기"}</p>
                {entry.confirmed && (
                  <ul className="flex flex-col gap-1">
                    {entry.confirmed.plan.medications.map(({ line }) => (
                      <li key={line.item_index}>
                        <span className="font-semibold">{line.drug_name_raw}</span>
                        {" · "}{line.dose_per_time !== null ? `1회 ${line.dose_per_time}${line.dose_unit ?? ""}` : "1회량 미기재"}
                        {" · "}{line.times_per_day !== null ? `1일 ${line.times_per_day}회` : "횟수 미기재"}
                        {line.total_days !== null && ` · ${line.total_days}일`}
                        {line.instructions_raw && ` · ${line.instructions_raw}`}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <OriginalPageLinks pages={[{ id: entry.id, page_no: 1, localImageUrl: `/local/data?id=${entry.id}&file=image` }]} />
                  <Button asChild variant="outline">
                    {entry.confirmed
                      ? <a href={`/local/data?id=${entry.id}&file=pdf`}>가족용 요약 PDF 내려받기</a>
                      : <Link href={`/local?document=${entry.id}`}>입력·확인 계속하기</Link>}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="local-upload" className="flex flex-col gap-3">
        <h2 id="local-upload" className="text-xl font-bold">처방전 추가</h2>
        <LocalUpload />
      </section>
    </main>
  );
}
