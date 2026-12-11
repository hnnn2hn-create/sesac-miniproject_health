// [MVP 전용 — 0b B-0에서 삭제] 시연 모드 스위치(PRD 6.5 ACC-7).
// 켜지면 로그인 없이 seed/demo.json의 현재 사용자로 홈에 들어가고, 데이터는 메모리 저장소를 쓴다.
// 서버 전용 환경 변수(NEXT_PUBLIC_ 금지, ACC-4).
export function isDemoMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MVP_DEMO_MODE === "1";
}
