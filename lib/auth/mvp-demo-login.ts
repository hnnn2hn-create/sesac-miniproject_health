// [MVP 전용 — 0b 베타 준비를 시작하기 전에 이 파일과 사용처를 지운다(MVP-SPEC B-0)]
// 시연용 계정으로 자동 로그인해 로그인 화면을 건너뛴다. 가상 데이터 시연만을 위한 것이다.
// 로그인을 없애는 것이 아니라 시연 계정으로 대신 로그인하므로 RLS·동의 검사는 그대로 동작한다.
// 서버 전용 환경 변수만 쓴다(NEXT_PUBLIC_ 금지, ACC-4). 세 값이 모두 있을 때만 켜진다.

export type DemoCredentials = { email: string; password: string };

export function mvpDemoCredentials(env: NodeJS.ProcessEnv = process.env): DemoCredentials | null {
  if (env.MVP_DEMO_AUTO_LOGIN !== "1") return null;
  const email = env.MVP_DEMO_EMAIL;
  const password = env.MVP_DEMO_PASSWORD;
  if (!email || !password) return null;
  return { email, password };
}
