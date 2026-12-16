import { Button } from "@/components/ui/button";
import { ko } from "@/lib/copy/ko";
import type { DrugCandidate } from "@/lib/meds/drug-candidates";

export function DrugCandidateOptions({
  candidates,
  onSelect,
}: {
  candidates: readonly DrugCandidate[];
  onSelect: (name: string) => void;
}) {
  if (!candidates.length) return null;
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border p-3">
      <p className="font-semibold">{ko.demo.review.drugCandidates}</p>
      <p className="text-sm text-muted-foreground">{ko.demo.review.drugCandidateHint}</p>
      <a href="https://www.data.go.kr/data/15067462/fileData.do" target="_blank" rel="noreferrer"
        className="text-sm text-muted-foreground underline">
        출처 · 건강보험심사평가원 약가마스터 · 2026-11-30 · 300개 표본
      </a>
      <ul className="flex flex-wrap gap-2">
        {candidates.map(({ name, strength }) => (
          <li key={name}>
            <Button type="button" variant="outline" onClick={() => onSelect(name)}
              className="h-auto whitespace-normal text-left">
              {name}{strength && ` · ${ko.demo.review.drugStrength(strength)}`}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
