import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/auth/routes";

export default function Index() {
  redirect(process.env.PRESENTATION_HOME === "1" ? "/presentation" : HOME_PATH);
}
