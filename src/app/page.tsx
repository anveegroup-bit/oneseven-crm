import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export default async function Index() {
  redirect((await getSession()) ? "/crm" : "/login");
}
