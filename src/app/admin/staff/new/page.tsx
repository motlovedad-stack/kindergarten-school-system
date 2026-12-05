import Link from "next/link";
import { requirePageActor } from "@/lib/session";
import { can } from "@/lib/domain/permissions";
import { PageHeader } from "@/components/ui";
import { NewStaffForm } from "./form";

export const metadata = { title: "Add staff" };

export default async function NewStaffPage() {
  const actor = await requirePageActor("staff:manage");
  return (
    <>
      <PageHeader title="Add staff member" subtitle="Creates their profile and login account." actions={<Link href="/admin/staff" className="text-sm font-medium text-brand-700">← Back</Link>} />
      <NewStaffForm canPrincipal={can(actor.role, "staff:manage_principal")} />
    </>
  );
}
