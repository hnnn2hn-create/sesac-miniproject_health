// 지금 시각 기준으로 집계해 서버에서 renderToBuffer로 만든다. 건강정보라 캐시하지 않는다.
import { readCard } from "@/lib/data/card";
import { readProfileContext } from "@/lib/data/home";
import { ageOn, kstDate } from "@/lib/date/kst";
import { kstIso } from "@/lib/card/aggregate";
import { renderCardPdf } from "@/lib/pdf/card-pdf";
import { SHARE_RESPONSE_HEADERS } from "@/lib/share/link";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const ctx = await readProfileContext();
  if (!ctx) return new Response(null, { status: 401, headers: SHARE_RESPONSE_HEADERS });
  const requested = new URL(request.url).searchParams.get("profile");
  const selected = requested === null ? ctx.selected : ctx.profiles.find(p => p.profile.id === requested);
  if (!selected) return new Response(null, { status: 404, headers: SHARE_RESPONSE_HEADERS });
  const now = new Date();
  const { profile } = selected;
  const card = await readCard(ctx.supabase, profile.id, now);
  if (!card) return new Response(null, { status: 404, headers: SHARE_RESPONSE_HEADERS });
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
}
