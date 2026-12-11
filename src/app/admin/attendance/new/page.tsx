import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { ManualForm } from "./form";
import { schoolDate } from "@/lib/domain/time";
import Link from "next/link";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Thêm chấm công") };
}

export default async function NewAttendance() {
  const t = await getT();
  const actor = await requirePageActor("attendance:manage");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const staff = (await services(actor).repos.staff.list())
    .filter((s) => s.employment_status === "active" && (s.staff_id !== actor.staff_id || actor.role === "principal"))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  return (
    <>
      <PageHeader title={t("Thêm chấm công bị thiếu")} subtitle={t("Cho các ca chưa được ghi nhận (VD: không có điện thoại).")} actions={<Link href="/admin/attendance" className="text-sm font-medium text-brand-700">{t("← Quay lại")}</Link>} />
      <ManualForm staff={staff.map((s) => ({ id: s.staff_id, name: s.full_name }))} today={schoolDate(new Date(), tz)} />
    </>
  );
}
