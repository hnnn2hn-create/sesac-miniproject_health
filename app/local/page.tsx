import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { OriginalPageLinks } from "@/components/demo/page-overlay";
import { isLocalRecordsRequest, listLocalPrescriptions, readLocalPrescription } from "@/lib/data/local-prescriptions";
import { readPrescriptionDrugCatalog } from "@/lib/meds/drug-catalog";
import { isValidDate } from "@/lib/date/kst";
import { LocalEntry, LocalUpload } from "./flow";

export default async function LocalRecordsPage({ searchParams }: {
  searchParams: Promise<{ document?: string; manual?: string; q?: string; from?: string; to?: string }>;
}) {
  if (!isLocalRecordsRequest((await headers()).get("host"))) notFound();
  const { document, manual, q, from, to } = await searchParams;
  const record = typeof document === "string" ? readLocalPrescription(document) : null;
  if (document && !record) notFound();
  if (record && !record.confirmed) {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-8">
        <LocalEntry id={record.id} draft={record.draft} manual={manual === "1"} drugCatalog={await readPrescriptionDrugCatalog()} />
      </main>
    );
  }
  const allRecords = listLocalPrescriptions();
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const start = typeof from === "string" ? from : "";
  const end = typeof to === "string" ? to : "";
  const invalidDates = Boolean((start && !isValidDate(start)) || (end && !isValidDate(end)) || (start && end && start > end));
  const normalize = (text: string) => text.normalize("NFKC").replace(/\s/g, "").toLocaleLowerCase("ko");
  const records = allRecords.filter((entry) => {
    if (invalidDates) return false;
    const prescription = entry.confirmed?.plan.records.find((row) => row.record_type === "prescription");
    const text = [prescription?.institution_name, prescription?.occurred_on,
      ...entry.confirmed?.plan.medications.map(({ line }) => line.drug_name_raw) ?? []].join(" ");
    return normalize(text).includes(normalize(query))
      && (!start || Boolean(prescription && prescription.occurred_on >= start))
      && (!end || Boolean(prescription && prescription.occurred_on <= end));
  });
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-8">
      <h1 className="text-2xl font-bold">건강내비 · 내 PC 기록</h1>
      <p>처방전 한 장을 가린 뒤 이 PC의 AI로 읽거나 직접 입력하고 확인하세요. 가족에게 건넬 때는 확정한 기록의 요약 PDF를 내려받으세요.</p>
      <p className="text-sm text-muted-foreground">이 화면은 이 PC를 사용하는 사람이 볼 수 있습니다. 가족에게 공유할 파일은 아래 요약 PDF입니다.</p>
      <section id="timeline" aria-labelledby="local-timeline" className="flex flex-col gap-3">
        <h2 id="local-timeline" className="text-xl font-bold">저장한 처방전</h2>
        <p className="text-sm text-muted-foreground">확인 대기 기록을 먼저, 확정한 기록은 최근 처방일 순으로 표시합니다.</p>
        <form action="/local#timeline" method="get" className="flex flex-col gap-3 rounded-lg border p-4">
          <label className="flex flex-col gap-1">
            <span>병원 또는 약 이름 검색</span>
            <input name="q" type="search" defaultValue={query} maxLength={100}
              className="rounded-md border px-3 py-2" />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1">
              <span>처방일 시작</span>
              <input name="from" type="date" defaultValue={isValidDate(start) ? start : ""}
                className="rounded-md border px-3 py-2" />
            </label>
            <label className="flex flex-col gap-1">
              <span>처방일 끝</span>
              <input name="to" type="date" defaultValue={isValidDate(end) ? end : ""}
                className="rounded-md border px-3 py-2" />
            </label>
          </div>
          <div className="flex gap-2">
            <Button type="submit">찾기</Button>
            <Button asChild variant="outline"><Link href="/local#timeline">전체 보기</Link></Button>
          </div>
        </form>
        {invalidDates && <p role="alert">처방일을 확인해 주세요. 시작일은 끝 날짜보다 늦을 수 없습니다.</p>}
        <p role="status" className="text-sm text-muted-foreground">{records.length}건 표시 · 전체 {allRecords.length}건</p>
        {records.length === 0 && !invalidDates && (
          <p className="text-muted-foreground">{allRecords.length === 0
            ? "아직 이 PC에 저장한 처방전이 없습니다." : "검색 조건에 맞는 기록이 없습니다."}</p>
        )}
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
                  {entry.confirmed && (
                    <Button asChild variant="outline">
                      <a href={`/local/data?id=${entry.id}&file=pdf&preview=1`} target="_blank" rel="noreferrer">
                        가족용 요약 미리 보기
                      </a>
                    </Button>
                  )}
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
