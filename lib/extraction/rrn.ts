// 추출 결과 주민등록번호 형식 검사(F-01-R2c ②, AC-F01-20). 저장 전에 모델 원출력 전체와 필드 값을 본다.
// 형식: 생년월일 6자리(YYMMDD) + 성별 1자리로 시작하는 13자리. 하이픈(또는 공백) 유무 무관.
// 오탐을 줄이려고 앞 6자리가 실제 날짜이고 7번째 자리가 1~8인 경우만 번호로 본다.
// 체크섬은 쓰지 않는다(2020-10 이후 번호는 뒤 6자리가 임의 숫자라 검증 공식이 맞지 않음).
// 찾은 번호는 돌려주지 않는다(로그·오류에 값을 남기지 않기 위해 있음/없음만).

// 구분자: 하이픈·대시류(‐ ‑ – — −)나 공백, 앞뒤 공백 허용. 소수점 뒤 숫자(0.9001011234567)는 번호로 보지 않는다.
const CANDIDATE = /(?<![\d.])(\d{2})(\d{2})(\d{2})\s*[-‐‑–—−]?\s*([1-8])\d{6}(?!\d)/g;

/** 성별 자리로 세기를 정한다: 1·2·5·6 → 1900년대, 3·4·7·8 → 2000년대. */
function centuryOf(genderDigit: number): number {
  return genderDigit === 1 || genderDigit === 2 || genderDigit === 5 || genderDigit === 6 ? 1900 : 2000;
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** 문자열에 주민등록번호 형식이 하나라도 있으면 true. */
export function containsRrn(text: string): boolean {
  // 전각 숫자·기호(９００１０１－…)를 반각으로 맞춘다.
  for (const m of text.normalize("NFKC").matchAll(CANDIDATE)) {
    const gender = Number(m[4]);
    if (isRealDate(centuryOf(gender) + Number(m[1]), Number(m[2]), Number(m[3]))) return true;
  }
  return false;
}

/** 값 트리(객체·배열·문자열·숫자) 어디에든 번호 형식이 있으면 true. 숫자 값도 문자열로 바꿔 본다. */
export function valueContainsRrn(value: unknown): boolean {
  if (typeof value === "string") return containsRrn(value);
  if (typeof value === "number" || typeof value === "bigint") return containsRrn(String(value));
  if (Array.isArray(value)) return value.some(valueContainsRrn);
  if (value !== null && typeof value === "object") return Object.values(value).some(valueContainsRrn);
  return false;
}
