// NEXT_PUBLIC_ 변수는 이 2개뿐이다(PRD 6.5 ACC-4). 정적 치환되도록 이름을 그대로 적는다.
function readSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export function hasSupabaseEnv(): boolean {
  return readSupabaseEnv() !== null;
}

export function supabaseEnv(): { url: string; anonKey: string } {
  const config = readSupabaseEnv();
  if (!config) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL과 NEXT_PUBLIC_SUPABASE_ANON_KEY를 .env.local에 설정하세요.");
  }
  return config;
}
