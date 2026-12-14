// 서명 URL 전용 모듈(PRD 8.5 Storage 정책, NFR-04 두 번째 예외). RLS 우회 키를 쓰는 허용 경로 2곳 중 하나다.
// 입력은 경로 하나뿐이고 유효시간은 30초로 고정한다(H-08). 부르기 전에 호출자가 can_view_page로 권한을 확인한다.
import "server-only";
import { createClient } from "@supabase/supabase-js";

export const SIGNED_URL_TTL_SECONDS = 30;

export async function createPageSignedUrl(storagePath: string): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("서명 URL을 만들 서버 설정이 없습니다.");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.storage.from("documents").createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (error || !data) throw new Error("서명 URL을 만들지 못했습니다.");
  return data.signedUrl;
}
