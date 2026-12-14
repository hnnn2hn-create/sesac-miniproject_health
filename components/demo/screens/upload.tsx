// [MVP 전용 — 0b B-0에서 삭제] SCR-03 서류 올리기, SCR-04 가리기(시연: 예시 그림).
// 실제 촬영·정규화·가리기·업로드는 S1-3에서 만든다.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import { Card, PageTitle, SoonButton, ViewOnlyHint } from "../ui";

export function UploadScreen({ canEdit }: { canEdit: boolean }) {
  return (
    <>
      <PageTitle title={ko.demo.upload.title} back="/home" />
      <p>{ko.demo.upload.intro}</p>
      <ViewOnlyHint canEdit={canEdit} />
      <div className="flex flex-col gap-2">
        <SoonButton label={ko.demo.upload.camera} variant="default" />
        <SoonButton label={ko.demo.upload.gallery} />
        <SoonButton label={ko.demo.upload.pdf} />
      </div>
      <ul className="list-disc pl-6 text-muted-foreground">
        {ko.demo.upload.tips.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <Card>
        <p className="mb-3 text-muted-foreground">{ko.demo.upload.sampleHint}</p>
        {canEdit ? (
          <Button asChild variant="secondary" className="w-full">
            <Link href="/documents/new/mask">{ko.demo.upload.sample}</Link>
          </Button>
        ) : (
          <Button variant="secondary" className="w-full" disabled>
            {ko.demo.upload.sample}
          </Button>
        )}
      </Card>
    </>
  );
}

/** 가상 처방전 그림. 주민등록번호 칸(고정)과 이름 칸이 검게 칠해진 모습만 보여 준다. */
function SamplePrescription() {
  return (
    <svg viewBox="0 0 300 400" role="img" aria-label={ko.demo.mask.sampleLabel} className="w-full rounded-lg border bg-white">
      <text x="150" y="36" textAnchor="middle" fontSize="20" fontWeight="bold" fill="#111827">
        처 방 전
      </text>
      <text x="20" y="72" fontSize="12" fill="#111827">가상내과의원</text>
      <text x="20" y="100" fontSize="12" fill="#111827">성명</text>
      <rect x="60" y="86" width="90" height="20" fill="#111827" />
      <text x="20" y="128" fontSize="12" fill="#111827">주민등록번호</text>
      <rect x="100" y="114" width="170" height="20" fill="#111827" stroke="#1d4ed8" strokeWidth="3" />
      <text x="20" y="170" fontSize="12" fill="#111827">처방 의약품</text>
      {["암로디핀베실산염정 5mg  1  1  30", "메트포르민염산염정 500mg  1  2  200", "아토르바스타틴칼슘정 10mg  0.5  0  30"].map((line, i) => (
        <text key={line} x="20" y={196 + i * 26} fontSize="11" fill="#111827">
          {line}
        </text>
      ))}
      <text x="20" y="320" fontSize="12" fill="#111827">교부일 2026-11-02</text>
    </svg>
  );
}

export function MaskScreen({ canEdit }: { canEdit: boolean }) {
  return (
    <>
      <PageTitle title={ko.demo.mask.title} back="/documents/new" />
      <p>{ko.demo.mask.intro}</p>
      <SamplePrescription />
      <p className="rounded-lg bg-accent p-3 text-accent-foreground">{ko.demo.mask.fixedArea}</p>
      <div className="grid grid-cols-2 gap-2">
        <SoonButton label={ko.demo.mask.addArea} />
        <SoonButton label={ko.demo.mask.noNumber} />
      </div>
      {canEdit ? (
        <Button asChild size="lg">
          <Link href="/documents/new/review">{ko.demo.mask.done}</Link>
        </Button>
      ) : (
        <Button size="lg" disabled>
          {ko.demo.mask.done}
        </Button>
      )}
    </>
  );
}
