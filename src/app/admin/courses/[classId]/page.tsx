import Link from "next/link";
import { notFound } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { addDays, schoolDate } from "@/lib/domain/time";
import { formatMoney } from "@/lib/domain/locale";
import { NotFoundError } from "@/lib/repositories/driver";
import { ValidationError } from "@/lib/errors";
import { isoWeekday } from "@/lib/services/course-service";
import { CourseClassForm } from "../class-form";
import { CoursesOff } from "../off";
import { ENROLLMENT_STATUS_LABEL, SESSION_STATUS_LABEL, SESSION_STATUS_TONE, WEEKDAY_LABEL } from "../labels";
import { AddLessonForm, CancelLesson, EndSchedule, EnrollForm, EnrollmentFee, EnrollmentStatusForm, GenerateForm, ScheduleRow } from "./parts";
import { can } from "@/lib/domain/permissions";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Lớp theo khóa") };
}

/** How many days of lessons the page lists, from today. */
const UPCOMING_DAYS = 28;

export default async function CourseClassPage({ params }: { params: Promise<{ classId: string }> }) {
  const t = await getT();
  const actor = await requirePageActor("courses:manage");
  const { classId } = await params;
  const svc = services(actor);
  if (!(await svc.courses.enabled())) return (<><PageHeader title={t("Lớp theo khóa")} /><CoursesOff admin /></>);
  let found;
  try {
    found = await svc.courses.courseClass(actor, classId);
  } catch (e) {
    if (e instanceof NotFoundError || e instanceof ValidationError) notFound();
    throw e;
  }
  const { cls, course } = found;
  const { timeZone, currency } = await schoolLocale(actor.school_id);
  const today = schoolDate(new Date(), timeZone);
  const [courses, staff, slots, roster, lessons, students] = await Promise.all([
    svc.courses.listCourses(actor),
    svc.repos.staff.list(),
    svc.courses.listSchedules(actor, classId),
    svc.courses.roster(actor, classId),
    svc.courses.timetable(actor, addDays(today, -7), addDays(today, UPCOMING_DAYS), { classId }),
    svc.repos.students.list(),
  ]);
  // Course fees (step 4): only for people who manage billing.
  const fees = can(actor.role, "billing:manage") ? await svc.billing.enrollmentFees(actor, classId) : null;
  const teachers = staff.filter((s) => s.employment_status === "active").map((s) => ({ id: s.staff_id, name: s.full_name }));
  const staffName = new Map(staff.map((s) => [s.staff_id, s.full_name]));
  const courseOptions = courses.filter((c) => c.status === "active" || c.course_id === cls.course_id).map((c) => ({ id: c.course_id, name: c.name }));
  const inClass = new Set(roster.map((r) => r.student.student_id));
  const canEnroll = students
    .filter((s) => s.status !== "inactive" && !inClass.has(s.student_id))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "vi"))
    .map((s) => ({ id: s.student_id, name: s.full_name }));
  const current = slots.filter((s) => !s.valid_to || s.valid_to >= today);
  const ended = slots.filter((s) => s.valid_to && s.valid_to < today);
  const active = roster.filter((r) => r.enrollment?.status === "active").length;
  return (
    <>
      <PageHeader
        title={cls.class_name}
        subtitle={[course?.name, cls.assigned_teacher ? staffName.get(cls.assigned_teacher) : "", t("{n} học sinh", { n: active }) + (cls.capacity ? ` / ${cls.capacity}` : "")].filter(Boolean).join(" · ")}
        actions={<Link href="/admin/courses" className="text-sm font-medium text-brand-700">{t("← Khóa học")}</Link>}
      />

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Lịch học hằng tuần")}</h2>
      <Card className="mb-6 divide-y divide-slate-100">
        {current.map((s) => (
          <div key={s.schedule_id}>
            <ScheduleRow classId={classId} s={s} teachers={teachers} />
            {s.valid_to ? <p className="px-4 pb-4 text-xs text-slate-500">{t("Kết thúc sau ngày {d}", { d: s.valid_to })}</p> : <EndSchedule id={s.schedule_id} today={today} />}
          </div>
        ))}
        <div className="bg-slate-50">
          <p className="px-4 pt-4 text-sm font-semibold">{t("Thêm giờ học trong tuần")}</p>
          <ScheduleRow classId={classId} teachers={teachers} />
        </div>
        {ended.length > 0 && (
          <p className="p-4 text-xs text-slate-500">
            {t("Lịch đã kết thúc:")} {ended.map((s) => `${t(WEEKDAY_LABEL[s.weekday])} ${s.start_time}-${s.end_time} (${s.valid_to})`).join(", ")}
          </p>
        )}
      </Card>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Buổi học")}</h2>
      <Card className="mb-6 divide-y divide-slate-100">
        <div>
          <p className="px-4 pt-4 text-sm text-slate-600">{t("Tạo các buổi học theo lịch hằng tuần. Chạy lại không tạo trùng.")}</p>
          <GenerateForm classId={classId} from={cls.start_date && cls.start_date > today ? cls.start_date : today} to={addDays(today, UPCOMING_DAYS)} />
        </div>
        {lessons.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">{t("Chưa có buổi học nào trong {n} ngày tới.", { n: UPCOMING_DAYS })}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {lessons.map((l) => (
              <li key={l.session_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <Link href={`/admin/timetable/${l.session_id}`} className="min-w-48 font-medium text-brand-700 hover:underline">
                  {t(WEEKDAY_LABEL[isoWeekday(l.date)])} {l.date} · {l.start_time}-{l.end_time}
                </Link>
                <span className="text-slate-600">{l.room}</span>
                <span className="text-slate-600">{l.teacher_id ? staffName.get(l.teacher_id) ?? "" : ""}</span>
                <Badge tone={SESSION_STATUS_TONE[l.status]}>{t(SESSION_STATUS_LABEL[l.status])}</Badge>
                {l.note && <span className="text-slate-500">{l.note}</span>}
                {(l.status === "scheduled" || l.status === "makeup") && l.date >= today && <span className="ml-auto"><CancelLesson id={l.session_id} /></span>}
              </li>
            ))}
          </ul>
        )}
        <div className="bg-slate-50">
          <p className="px-4 pt-4 text-sm font-semibold">{t("Thêm buổi học bù")}</p>
          <AddLessonForm classId={classId} teachers={teachers} today={today} />
        </div>
      </Card>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Học sinh trong lớp")}</h2>
      <Card className="mb-6 divide-y divide-slate-100">
        {roster.length === 0 && <p className="p-4 text-sm text-slate-500">{t("Chưa có học sinh nào.")}</p>}
        {roster.map((r) => (
          <div key={r.student.student_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
            <span className="min-w-48 font-medium text-slate-900">{r.student.full_name}</span>
            <span className="text-slate-500">{r.enrollment?.start_date ? t("từ {d}", { d: r.enrollment.start_date }) : ""}</span>
            {r.enrollment && <Badge tone={r.enrollment.status === "active" ? "green" : "amber"}>{t(ENROLLMENT_STATUS_LABEL[r.enrollment.status])}</Badge>}
            {r.enrollment && r.enrollment.price_override != null && <span className="text-slate-500">{t("giá riêng {v}", { v: formatMoney(r.enrollment.price_override, currency) })}</span>}
            {r.enrollment && fees && course && (
              <EnrollmentFee id={r.enrollment.enrollment_id} plan={course.fee_plan} billed={fees.get(r.enrollment.enrollment_id)?.billed ?? false} left={fees.get(r.enrollment.enrollment_id)?.balance?.left ?? null} />
            )}
            {r.enrollment && <span className="ml-auto"><EnrollmentStatusForm id={r.enrollment.enrollment_id} status={r.enrollment.status} /></span>}
          </div>
        ))}
        <div className="bg-slate-50">
          <p className="px-4 pt-4 text-sm font-semibold">{t("Ghi danh học sinh")}</p>
          {canEnroll.length ? <EnrollForm classId={classId} students={canEnroll} today={today} /> : <p className="p-4 text-sm text-slate-500">{t("Không còn học sinh nào để ghi danh. Thêm học sinh ở mục Học sinh.")}</p>}
        </div>
      </Card>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Thông tin lớp")}</h2>
      <Card>
        <CourseClassForm c={cls} courses={courseOptions} teachers={teachers} showPay={can(actor.role, "payroll:view")} />
      </Card>
    </>
  );
}

function isoDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}
