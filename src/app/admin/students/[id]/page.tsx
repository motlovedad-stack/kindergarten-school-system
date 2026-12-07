import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor, services } from "@/lib/session";
import { NotFoundError } from "@/lib/repositories/driver";
import { PageHeader } from "@/components/ui";
import { StudentForm } from "../student-form";

export const metadata = { title: "Học sinh" };

export default async function EditStudent({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor("students:manage");
  const { id } = await params;
  const svc = services().students;
  let student;
  try {
    student = await svc.get(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const classes = await svc.listClasses(actor);
  return (
    <>
      <PageHeader title={student.full_name} subtitle={student.student_id} actions={<Link href="/admin/students" className="text-sm font-medium text-brand-700">← Quay lại</Link>} />
      <StudentForm student={student} classes={classes} />
    </>
  );
}
