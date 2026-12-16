import { redirect } from "next/navigation";
import { CONSENT_PATH } from "@/lib/auth/routes";

export default function SettingsConsentsPage() {
  redirect(CONSENT_PATH);
}
