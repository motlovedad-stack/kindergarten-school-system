import { redirect } from "next/navigation";
import { requirePageActor } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";

export default async function Home() {
  const actor = await requirePageActor();
  redirect(isAdminRole(actor.role) ? "/admin" : "/me");
}
