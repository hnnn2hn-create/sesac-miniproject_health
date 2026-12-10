import type { MetadataRoute } from "next";
import { HOME_PATH } from "@/lib/auth/routes";
import { ko } from "@/lib/copy/ko";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: ko.appName,
    short_name: ko.appName,
    description: ko.appDescription,
    lang: "ko",
    start_url: HOME_PATH,
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
