import { redirect } from "next/navigation";
import { HOME_PATH } from "@/lib/auth/routes";

export default function Index() {
  redirect(HOME_PATH);
}
