import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { multiSchoolEnabled } from "@/lib/config";
import { can } from "@/lib/domain/permissions";
import { PageHeader } from "@/components/ui";
import { NewStaffForm } from "./form";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Thêm nhân sự") };
}

export default async function NewStaffPage() {
  const t = await getT();
  const actor = await requirePageActor("staff:manage");
  return (
    <>
      <PageHeader title={t("Thêm nhân sự")} subtitle={t("Tạo hồ sơ và tài khoản đăng nhập.")} actions={<Link href="/admin/staff" className="text-sm font-medium text-brand-700">{t("← Quay lại")}</Link>} />
      <NewStaffForm canPrincipal={can(actor.role, "staff:manage_principal")} multiSchool={multiSchoolEnabled()} courses={await services(actor).courses.enabled()} />
    </>
  );
}
