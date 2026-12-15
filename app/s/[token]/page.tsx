// PUB-01 공개 요약 카드(F-04-R5·R7b). 로그인 없이 연다. GET은 저장소를 읽지 않고 버튼 화면만 보낸다
// (조회수·max_views·열람 기록에 잡히지 않음, AC-F04-15). 응답 헤더 3종은 proxy.ts가 붙인다(AC-F04-5).
import type { Metadata } from "next";
import { PublicCardGate } from "@/components/public/card-gate";
import { ko } from "@/lib/copy/ko";
import { openSharedCardAction } from "./actions";

export const metadata: Metadata = {
  title: ko.publicCard.title,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ token: string }> };

export default async function PublicCardPage({ params }: Props) {
  const { token } = await params;
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-5 py-8">
      <PublicCardGate token={token} action={openSharedCardAction} />
    </main>
  );
}
