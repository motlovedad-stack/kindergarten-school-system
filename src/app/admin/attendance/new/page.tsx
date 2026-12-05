import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { ManualForm } from "./form";
import { vnDate } from "@/lib/domain/time";
import Link from "next/link";

export const metadata = { title: "Add attendance" };

export default async function NewAttendance() {
  const actor = await requirePageActor("attendance:manage");
  const staff = (await services().repos.staff.list())
    .filter((s) => s.employment_status === "active" && (s.staff_id !== actor.staff_id || actor.role === "principal"))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  return (
    <>
      <PageHeader title="Add missing attendance" subtitle="For shifts that were not recorded (e.g. phone not available)." actions={<Link href="/admin/attendance" className="text-sm font-medium text-brand-700">← Back</Link>} />
      <ManualForm staff={staff.map((s) => ({ id: s.staff_id, name: s.full_name }))} today={vnDate()} />
    </>
  );
}
