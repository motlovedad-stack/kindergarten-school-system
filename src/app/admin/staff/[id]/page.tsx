import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor, services } from "@/lib/session";
import { NotFoundError } from "@/lib/repositories/driver";
import { can } from "@/lib/domain/permissions";
import { PageHeader, Badge } from "@/components/ui";
import { vnDateTime } from "@/lib/domain/time";
import { EditStaffForm, StatusForm, ResetPasswordForm } from "./forms";

export const metadata = { title: "Sửa nhân sự" };

export default async function EditStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor("staff:manage");
  const { id } = await params;
  let s;
  try {
    s = await services().staff.get(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const canPrincipal = can(actor.role, "staff:manage_principal");
  const locked = s.role === "principal" && !canPrincipal;
  const { account, ...staff } = s;
  return (
    <>
      <PageHeader
        title={s.full_name}
        subtitle={<span className="flex flex-wrap items-center gap-2">{s.staff_id} {s.employment_status === "active" ? <Badge tone="green">Đang làm</Badge> : <Badge>Đã nghỉ</Badge>} {account?.last_login_at && <span>Đăng nhập gần nhất {vnDateTime(account.last_login_at)}</span>}</span>}
        actions={<><Link href={`/admin/attendance?staff=${s.staff_id}`} className="text-sm font-medium text-brand-700">Xem chấm công</Link><Link href="/admin/staff" className="text-sm font-medium text-brand-700">← Quay lại</Link></>}
      />
      {locked ? (
        <p className="text-sm text-slate-600">Chỉ hiệu trưởng mới sửa được tài khoản hiệu trưởng.</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2"><EditStaffForm id={s.staff_id} staff={staff} canPrincipal={canPrincipal} /></div>
          <div className="space-y-6">
            {s.staff_id !== actor.staff_id && <StatusForm id={s.staff_id} active={s.employment_status === "active"} />}
            {account && <ResetPasswordForm id={s.staff_id} />}
          </div>
        </div>
      )}
    </>
  );
}
