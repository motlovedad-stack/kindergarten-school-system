import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/domain/locale";
import { CourseRow } from "./course-row";
import { CourseClassForm } from "./class-form";
import { CoursesOff } from "./off";
import { FEE_PLAN_LABEL, WEEKDAY_LABEL } from "./labels";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Khóa học") };
}

export default async function CoursesPage() {
  const t = await getT();
  const actor = await requirePageActor("courses:manage");
  const svc = services(actor);
  if (!(await svc.courses.enabled())) return (<><PageHeader title={t("Khóa học")} /><CoursesOff admin /></>);
  const { currency } = await schoolLocale(actor.school_id);
  const [courses, classes, staff, schedules, enrollments] = await Promise.all([
    svc.courses.listCourses(actor),
    svc.courses.listCourseClasses(actor),
    svc.repos.staff.list(),
    svc.repos.classSchedules.list(),
    svc.repos.enrollments.list(),
  ]);
  const teachers = staff.filter((s) => s.employment_status === "active").map((s) => ({ id: s.staff_id, name: s.full_name }));
  const staffName = new Map(staff.map((s) => [s.staff_id, s.full_name]));
  const courseName = new Map(courses.map((c) => [c.course_id, c.name]));
  const activeCourses = courses.filter((c) => c.status === "active").map((c) => ({ id: c.course_id, name: c.name }));
  const students = new Map<string, number>();
  for (const e of enrollments) if (e.status === "active") students.set(e.class_id, (students.get(e.class_id) ?? 0) + 1);
  const slotsOf = (classId: string) =>
    schedules
      .filter((s) => s.class_id === classId && !s.valid_to)
      .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
      .map((s) => `${t(WEEKDAY_LABEL[s.weekday])} ${s.start_time}`)
      .join(", ");
  return (
    <>
      <PageHeader title={t("Khóa học")} subtitle={t("Khóa học là thứ trung tâm bán. Mỗi khóa có một hoặc nhiều lớp học theo lịch hằng tuần.")} />

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Lớp theo khóa")}</h2>
      <Card className="mb-8 divide-y divide-slate-100">
        {classes.length === 0 && <p className="p-4 text-sm text-slate-500">{courses.length ? t("Chưa có lớp nào. Tạo lớp đầu tiên bên dưới.") : t("Tạo một khóa học trước, rồi tạo lớp.")}</p>}
        {classes.map((c) => (
          <Link key={c.class_id} href={`/admin/courses/${c.class_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-slate-50">
            <span className="min-w-40 font-semibold text-slate-900">{c.class_name}</span>
            <span className="text-sm text-slate-600">{courseName.get(c.course_id ?? "") ?? ""}</span>
            <span className="text-sm text-slate-600">{c.assigned_teacher ? staffName.get(c.assigned_teacher) ?? "" : ""}</span>
            <span className="text-sm text-slate-500">{slotsOf(c.class_id) || t("Chưa có lịch học")}</span>
            <span className="ml-auto flex items-center gap-2 text-sm text-slate-600">
              {t("{n} học sinh", { n: students.get(c.class_id) ?? 0 })}{c.capacity ? ` / ${c.capacity}` : ""}
              {c.status !== "active" && <Badge>{t("Ngừng")}</Badge>}
            </span>
          </Link>
        ))}
        {activeCourses.length > 0 && (
          <div className="bg-slate-50">
            <p className="px-4 pt-4 text-sm font-semibold">{t("Tạo lớp")}</p>
            <CourseClassForm courses={activeCourses} teachers={teachers} />
          </div>
        )}
      </Card>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Khóa học")}</h2>
      <Card className="divide-y divide-slate-100">
        {courses.map((c) => (
          <div key={c.course_id}>
            <p className="px-4 pt-3 text-xs text-slate-500">{t(FEE_PLAN_LABEL[c.fee_plan])} · {formatMoney(c.price, currency)}</p>
            <CourseRow c={c} currency={currency} />
          </div>
        ))}
        <div className="bg-slate-50">
          <p className="px-4 pt-4 text-sm font-semibold">{t("Thêm khóa học")}</p>
          <CourseRow currency={currency} />
        </div>
      </Card>
      <p className="mt-3 text-xs text-slate-500">{t("Học phí theo khóa sẽ được dùng khi tạo bảng thu phí ở bước sau. Hiện tại bảng thu phí vẫn tính như cũ.")}</p>
    </>
  );
}
