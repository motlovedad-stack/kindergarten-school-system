import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { NotFoundError } from "@/lib/repositories/driver";
import { can } from "@/lib/domain/permissions";
import { PageHeader, Badge } from "@/components/ui";
import { schoolDateTime } from "@/lib/domain/time";
import { EditStaffForm, StatusForm, ResetPasswordForm } from "./forms";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Sửa nhân sự") };
}

export default async function EditStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const actor = await requirePageActor("staff:manage");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const { id } = await params;
  let s;
  try {
    s = await services(actor).staff.get(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const canPrincipal = can(actor.role, "staff:manage_principal");
  const locked = s.role === "principal" && !canPrincipal;
  const { account, ...staff } = s;
  const courses = await services(actor).courses.enabled();
  return (
    <>
      <PageHeader
        title={s.full_name}
        subtitle={<span className="flex flex-wrap items-center gap-2">{s.staff_id} {s.employment_status === "active" ? <Badge tone="green">{t("Đang làm")}</Badge> : <Badge>{t("Đã nghỉ")}</Badge>} {account?.last_login_at && <span>Đăng nhập gần nhất {schoolDateTime(account.last_login_at, tz)}</span>}</span>}
        actions={<><Link href={`/admin/attendance?staff=${s.staff_id}`} className="text-sm font-medium text-brand-700">{t("Xem chấm công")}</Link><Link href="/admin/staff" className="text-sm font-medium text-brand-700">{t("← Quay lại")}</Link></>}
      />
      {locked ? (
        <p className="text-sm text-slate-600">{t("Chỉ hiệu trưởng mới sửa được tài khoản hiệu trưởng.")}</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2"><EditStaffForm id={s.staff_id} staff={staff} canPrincipal={canPrincipal} courses={courses} /></div>
          <div className="space-y-6">
            {s.staff_id !== actor.staff_id && <StatusForm id={s.staff_id} active={s.employment_status === "active"} />}
            {account && <ResetPasswordForm id={s.staff_id} />}
          </div>
        </div>
      )}
    </>
  );
}
