// [MVP 전용 — S-03 스파이크, 0b B-0에서 삭제] 브라우저 정규화 확인 화면. 시연 모드에서만 열린다.
import { notFound } from "next/navigation";
import { S03Harness } from "@/components/demo/s03-harness";
import { MissingStore } from "@/components/demo/ui";
import { isDemoMode } from "@/lib/demo/mode";
import { loadDemo } from "@/lib/demo/session";

export default async function S03Page({ searchParams }: { searchParams: Promise<{ ac18?: string }> }) {
  if (!isDemoMode()) notFound();
  const ctx = await loadDemo();
  if (!ctx) return <MissingStore />;
  const { ac18 } = await searchParams;
  // 본인 프로필(목록 첫 번째)로 보낸다.
  return <S03Harness profileId={ctx.profiles[0].profile.id} ac18={ac18 === "1"} />;
}
