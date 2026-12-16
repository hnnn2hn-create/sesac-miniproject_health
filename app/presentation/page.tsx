import { redirect } from "next/navigation";
import { GUIDE_PATH } from "@/lib/auth/routes";

export default function LegacyPresentationPage() {
  redirect(GUIDE_PATH);
}
