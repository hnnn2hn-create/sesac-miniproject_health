// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 웹 푸시 시험 화면(PRD 9.2 S-07).
// 환경 변수(VAPID 키 2개, 시험 비밀번호)가 없으면 열리지 않는다. 공개 키는 서버에서 화면으로 넘긴다(NEXT_PUBLIC_ 금지, ACC-4).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PushHarness } from "@/components/spike/push-harness";
import { spikeConfig } from "@/lib/spike/push";

// 아이폰에서 '홈 화면에 추가'하면 이 화면이 바로 열리도록 시험 전용 manifest를 쓴다.
export const metadata: Metadata = { manifest: "/dev/push/manifest.webmanifest", robots: { index: false } };

export const dynamic = "force-dynamic";

export default function PushSpikePage() {
  const config = spikeConfig();
  if (!config) notFound();
  return <PushHarness publicKey={config.publicKey} />;
}
