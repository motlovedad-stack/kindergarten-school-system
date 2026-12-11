import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card, PageHeader } from "@/components/ui";
import { ClassRow } from "./class-row";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Lớp học") };
}

export default async function ClassesPage() {
  const t = await getT();
  const actor = await requirePageActor("students:manage");
  const { currency } = await schoolLocale(actor.school_id);
  const svc = services(actor);
  const [classes, staff, students] = await Promise.all([svc.students.listClasses(actor), svc.repos.staff.list(), svc.repos.students.list()]);
  const teachers = staff.filter((s) => s.employment_status === "active").map((s) => ({ id: s.staff_id, name: s.full_name }));
  const counts = new Map<string, number>();
  for (const s of students) if (s.status === "active") counts.set(s.class_id, (counts.get(s.class_id) ?? 0) + 1);
  return (
    <>
      <PageHeader title={t("Lớp học")} subtitle={t("Học phí và tiền ăn của lớp được dùng khi tạo bảng thu phí.")} />
      <Card className="divide-y divide-slate-100">
        {classes.map((c) => <ClassRow key={c.class_id} c={c} teachers={teachers} count={counts.get(c.class_id) ?? 0} currency={currency} />)}
        <div className="bg-slate-50 p-4">
          <p className="mb-2 text-sm font-semibold">{t("Thêm lớp")}</p>
          <ClassRow teachers={teachers} count={0} currency={currency} />
        </div>
      </Card>
    </>
  );
}
