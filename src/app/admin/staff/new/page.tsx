import Link from "next/link";
import { requirePageActor } from "@/lib/session";
import { can } from "@/lib/domain/permissions";
import { PageHeader } from "@/components/ui";
import { NewStaffForm } from "./form";

export const metadata = { title: "Thêm nhân sự" };

export default async function NewStaffPage() {
  const actor = await requirePageActor("staff:manage");
  return (
    <>
      <PageHeader title="Thêm nhân sự" subtitle="Tạo hồ sơ và tài khoản đăng nhập." actions={<Link href="/admin/staff" className="text-sm font-medium text-brand-700">← Quay lại</Link>} />
      <NewStaffForm canPrincipal={can(actor.role, "staff:manage_principal")} />
    </>
  );
}
