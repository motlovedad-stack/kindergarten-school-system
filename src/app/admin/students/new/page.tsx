import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { StudentForm } from "../student-form";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Thêm học sinh") };
}

export default async function NewStudent() {
  const t = await getT();
  const actor = await requirePageActor("students:manage");
  const { currency } = await schoolLocale(actor.school_id);
  const classes = (await services(actor).students.listClasses(actor)).filter((c) => c.status === "active");
  return (
    <>
      <PageHeader title={t("Thêm học sinh")} actions={<Link href="/admin/students" className="text-sm font-medium text-brand-700">{t("← Quay lại")}</Link>} />
      <StudentForm classes={classes} currency={currency} />
    </>
  );
}
