import { redirect } from "next/navigation";
import { GUIDE_PATH, HOME_PATH } from "@/lib/auth/routes";

export default function Index() {
  redirect(process.env.PRESENTATION_HOME === "1" ? GUIDE_PATH : HOME_PATH);
}
