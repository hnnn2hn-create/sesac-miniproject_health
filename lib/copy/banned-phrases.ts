// 앱 문구 금지 표현(PRD 6.4 EXP-1·EXP-2·EXP-4).
export const BANNED_PHRASES: readonly string[] = [
  // 진단·추정
  "의심",
  "가능성이 높",
  "질환일 수",
  // 권고
  "권장",
  "복용하세요",
  "중단하세요",
  "병원에 가 보세요",
  // 위험도
  "위험합니다",
  "고위험",
  "정상 범위",
  "이상 소견",
  "이상 없음",
  // 보험 판정
  "보장됩니다",
  "보장되지 않",
  "환급 예상",
  "청구 가능",
  "고지 대상",
  "고지하지 않아도",
];

/** EXP-4: 알림은 명령형 어미("~하세요", "~드세요" 등)를 쓰지 않는다. */
export const NOTIFICATION_IMPERATIVE = /(하세요|드세요|세요|십시오|하라|해라)/;

/** EXP-4: 알림 템플릿에 약 이름 자리표시자를 두지 않는다. 허용 자리표시자는 이것뿐이다. */
export const NOTIFICATION_PLACEHOLDERS: readonly string[] = ["name", "time", "slot"];

export function violations(key: string, text: string) {
  const compact = text.normalize("NFC").replace(/\s/g, "");
  return BANNED_PHRASES.filter((phrase) => compact.includes(phrase.replaceAll(" ", "")))
    .map((phrase) => key + " · " + phrase);
}
