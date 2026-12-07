import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { StudentForm } from "../student-form";

export const metadata = { title: "Thêm học sinh" };

export default async function NewStudent() {
  const actor = await requirePageActor("students:manage");
  const classes = (await services().students.listClasses(actor)).filter((c) => c.status === "active");
  return (
    <>
      <PageHeader title="Thêm học sinh" actions={<Link href="/admin/students" className="text-sm font-medium text-brand-700">← Quay lại</Link>} />
      <StudentForm classes={classes} />
    </>
  );
}
