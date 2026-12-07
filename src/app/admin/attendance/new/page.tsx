import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { ManualForm } from "./form";
import { vnDate } from "@/lib/domain/time";
import Link from "next/link";

export const metadata = { title: "Thêm chấm công" };

export default async function NewAttendance() {
  const actor = await requirePageActor("attendance:manage");
  const staff = (await services().repos.staff.list())
    .filter((s) => s.employment_status === "active" && (s.staff_id !== actor.staff_id || actor.role === "principal"))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  return (
    <>
      <PageHeader title="Thêm chấm công bị thiếu" subtitle="Cho các ca chưa được ghi nhận (VD: không có điện thoại)." actions={<Link href="/admin/attendance" className="text-sm font-medium text-brand-700">← Quay lại</Link>} />
      <ManualForm staff={staff.map((s) => ({ id: s.staff_id, name: s.full_name }))} today={vnDate()} />
    </>
  );
}
