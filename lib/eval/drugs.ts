// 식약처 의약품 제품 허가정보 파일(CSV)에서 약 이름·성분·함량을 읽는다(PRD D-11). 앱 코드는 이 모듈을 쓰지 않는다.
// 원본 파일은 저장소에 넣지 않고(크기), 경로를 받아 읽는다. 저장소에는 공공데이터 표본(eval/drugs/hira-sample.csv)과
// 손수 만든 예시(eval/drugs/fixture.csv, 테스트용 대체)만 둔다.
// 열 이름은 원본 파일 버전마다 다를 수 있어 후보 이름 중 처음 맞는 열을 쓴다.

export type DrugRow = { name: string; ingredient: string; strength: string };

const NAME_COLUMNS = ["품목명", "제품명", "item_name", "name"];
const INGREDIENT_COLUMNS = ["주성분명", "주성분", "성분명", "ingredient"];
const STRENGTH_COLUMNS = ["함량", "분량", "총량", "strength"];

/** 따옴표("") 처리를 포함한 CSV 한 줄 나누기. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * CSV 본문 → 약 목록. `#`로 시작하는 줄은 설명으로 건너뛴다. 이름이 비었거나 같은 이름이 다시 나오면 뺀다.
 * 약 이름 열을 찾지 못하면 오류.
 */
export function parseDrugCsv(text: string): DrugRow[] {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !l.startsWith("#"));
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]);
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const nameAt = col(NAME_COLUMNS);
  if (nameAt < 0) throw new Error(`약 이름 열(${NAME_COLUMNS.join("·")})을 찾지 못했습니다.`);
  const ingredientAt = col(INGREDIENT_COLUMNS);
  const strengthAt = col(STRENGTH_COLUMNS);
  const seen = new Set<string>();
  const rows: DrugRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const name = (cells[nameAt] ?? "").replace(/\s+/g, " ").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    rows.push({
      name,
      ingredient: ingredientAt >= 0 ? (cells[ingredientAt] ?? "") : "",
      strength: strengthAt >= 0 ? (cells[strengthAt] ?? "") : "",
    });
  }
  return rows;
}
