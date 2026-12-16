export type DrugCandidate = { name: string; strength: string };

function normalizeName(value: string) {
  return value.normalize("NFKC").toLowerCase()
    .replaceAll("밀리그램", "mg")
    .replaceAll("마이크로그램", "mcg")
    .replaceAll("밀리리터", "ml")
    .replace(/[^\p{L}\p{N}.]/gu, "");
}

export function findDrugCandidates(input: string, catalog: readonly DrugCandidate[]): DrugCandidate[] {
  const query = normalizeName(input);
  if (query.length < 2 || !/\p{L}/u.test(query)) return [];

  const exact: DrugCandidate[] = [];
  const prefixes: DrugCandidate[] = [];
  for (const candidate of catalog) {
    const name = normalizeName(candidate.name);
    if (name === query) {
      exact.push(candidate);
    } else if (name.startsWith(query)) {
      // 입력이 숫자로 끝나면 5를 50 또는 5.5의 접두사로 보지 않는다.
      if (/\d$/.test(query) && /^[\d.]/.test(name.slice(query.length))) continue;
      prefixes.push(candidate);
    }
  }
  return [...exact, ...prefixes].slice(0, 5);
}
