// [MVP 전용 — 0b B-0에서 삭제] 진료 전 요약 카드 PDF 받기(F-04-R4·R11, SCR-08). can_view면 보기 전용도 받는다.
// 지금 시각 기준으로 집계해 서버에서 renderToBuffer로 만든다. 건강정보라 캐시하지 않는다.
import { DataAccessError } from "@/lib/data";
import { ageOn, kstDate } from "@/lib/date/kst";
import { loadDemo } from "@/lib/demo/session";
import { kstIso } from "@/lib/card/aggregate";
import { renderCardPdf } from "@/lib/pdf/card-pdf";
import { SHARE_RESPONSE_HEADERS } from "@/lib/share/link";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const ctx = await loadDemo();
  if (!ctx) return new Response(null, { status: 404 });
  const now = new Date();
  try {
    const { profile } = ctx.selected;
    const card = await ctx.repo.getCard(profile.id, now);
    const pdf = await renderCardPdf({
      ...card,
      generated_at: kstIso(now),
      subject: { display_name: profile.display_name, age: ageOn(profile.birth_date, kstDate(now)) },
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        ...SHARE_RESPONSE_HEADERS,
        "Content-Type": "application/pdf",
        // 파일 이름에 이름·건강정보를 넣지 않는다.
        "Content-Disposition": `attachment; filename="card-${kstDate(now)}.pdf"`,
      },
    });
  } catch (e) {
    if (e instanceof DataAccessError) return new Response(null, { status: 404 });
    throw e;
  }
}
