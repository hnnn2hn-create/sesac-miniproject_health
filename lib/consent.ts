// MVP(Stage 0)에서 받는 동의 3종(PRD 6.2). 나머지 6종은 DB enum에만 있고 화면은 이후 단계에서 만든다.
export const MVP_CONSENT_TYPES = ["terms", "sensitive", "overseas_transfer"] as const;
export type MvpConsentType = (typeof MVP_CONSENT_TYPES)[number];

// 동의 문서 버전. 문서를 고치면 해당 항목의 버전을 올리고 다시 동의를 받는다.
export const CONSENT_VERSIONS: Record<MvpConsentType, string> = {
  terms: "v1",
  sensitive: "v1",
  overseas_transfer: "v1",
};

export function isMvpConsentType(value: unknown): value is MvpConsentType {
  return typeof value === "string" && (MVP_CONSENT_TYPES as readonly string[]).includes(value);
}
