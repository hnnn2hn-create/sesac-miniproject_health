// [MVP 전용 — S-07 스파이크, S4-5 본 구현 때 삭제] 시험 화면 전용 manifest.
// 아이폰 홈 화면 앱(PWA)이 /dev/push에서 바로 열리게 한다. iOS 웹 푸시는 display standalone이 필요하다.
import { ko } from "@/lib/copy/ko";

export function GET() {
  return Response.json(
    {
      name: ko.devPush.title,
      short_name: "푸시 시험",
      start_url: "/dev/push",
      scope: "/dev/push",
      display: "standalone",
      background_color: "#f8fafc",
      theme_color: "#0f766e",
      icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
    },
    { headers: { "content-type": "application/manifest+json" } },
  );
}
