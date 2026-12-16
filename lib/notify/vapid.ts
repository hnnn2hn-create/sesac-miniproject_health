// 웹 푸시 VAPID 설정(PRD 9장 웹 푸시 행, F-15). 서버 전용 환경 변수(NEXT_PUBLIC_ 금지, ACC-4).
// 공개 키는 서버가 화면(SCR-21)으로 넘긴다. 둘 다 없으면 알림 켜기·발송을 하지 않는다.
export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

/** subject는 https 또는 mailto만 된다. VAPID_SUBJECT가 없으면 https 배포 주소, 그것도 아니면 예시 메일 주소를 쓴다. */
export function vapidConfig(env: Record<string, string | undefined> = process.env, origin?: string): VapidConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const configured = env.VAPID_SUBJECT?.trim();
  const subject =
    configured && /^(https:\/\/|mailto:)/.test(configured)
      ? configured
      : origin?.startsWith("https://")
        ? origin
        : "mailto:notify@example.com";
  return { publicKey, privateKey, subject };
}
