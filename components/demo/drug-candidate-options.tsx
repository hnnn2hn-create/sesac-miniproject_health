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
