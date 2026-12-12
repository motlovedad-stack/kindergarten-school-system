import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { addDays, schoolDate, schoolDateTime } from "@/lib/domain/time";
import { isAdminRole } from "@/lib/domain/permissions";
import { NotFoundError } from "@/lib/repositories/driver";
import { AuthorizationError } from "@/lib/errors";
import { LESSON_BACKDATE_DAYS, isoWeekday } from "@/lib/services/course-service";
import { AttendanceSheet } from "../../student-attendance/sheet";
import { CoursesOff } from "../../courses/off";
import { CancelLesson } from "../../courses/[classId]/parts";
import { SESSION_STATUS_LABEL, SESSION_STATUS_TONE, WEEKDAY_LABEL } from "../../courses/labels";
import { MarkHeld } from "./held";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Buổi học") };
}

/** One lesson: confirm it took place, and take attendance for it. */
export default async function LessonPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const t = await getT();
  const actor = await requirePageActor("lessons:teach");
  const { sessionId } = await params;
  const svc = services(actor);
  const admin = isAdminRole(actor.role);
  if (!(await svc.courses.enabled())) return (<><PageHeader title={t("Buổi học")} /><CoursesOff admin={admin} /></>);
  let sheet;
  try {
    sheet = await svc.courses.lessonSheet(actor, sessionId);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof AuthorizationError) redirect("/forbidden");
    throw e;
  }
  const { session: l, cls, rows, lastSaved } = sheet;
  const { timeZone } = await schoolLocale(actor.school_id);
  const today = schoolDate(new Date(), timeZone);
  const staff = await svc.repos.staff.list();
  const teacher = l.teacher_id ? staff.find((s) => s.staff_id === l.teacher_id)?.full_name ?? "" : "";
  const open = l.status === "scheduled" || l.status === "makeup";
  const mine = admin || (!!l.teacher_id && l.teacher_id === actor.staff_id);
  const canTake = l.status !== "cancelled" && l.date <= today && (admin || l.date >= addDays(today, -LESSON_BACKDATE_DAYS));
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={cls.class_name}
        subtitle={`${t(WEEKDAY_LABEL[isoWeekday(l.date)])} ${l.date} · ${l.start_time}-${l.end_time}${l.room ? ` · ${l.room}` : ""}${teacher ? ` · ${teacher}` : ""}`}
        actions={<Link href={`/admin/timetable?week=${l.date}`} className="text-sm font-medium text-brand-700">{t("← Thời khóa biểu")}</Link>}
      />
      <Card className="mb-4 space-y-3 p-4">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={SESSION_STATUS_TONE[l.status]}>{t(SESSION_STATUS_LABEL[l.status])}</Badge>
          {l.held_at && <span className="text-slate-500">{t("Xác nhận lúc {time}", { time: schoolDateTime(l.held_at, timeZone) })}</span>}
          {l.note && <span className="text-slate-600">{l.note}</span>}
        </p>
        {open && mine && l.date <= today && <MarkHeld id={l.session_id} />}
        {open && admin && l.date >= today && <CancelLesson id={l.session_id} />}
        {admin && cls.kind === "course" && <Link href={`/admin/courses/${cls.class_id}`} className="block text-sm font-medium text-brand-700">{t("Mở lớp")}</Link>}
      </Card>

      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{t("Điểm danh buổi học")}</h2>
      {l.status === "cancelled" ? (
        <Card className="p-5 text-sm text-slate-600">{t("Buổi học đã hủy, không cần điểm danh.")}</Card>
      ) : l.date > today ? (
        <Card className="p-5 text-sm text-slate-600">{t("Buổi học chưa diễn ra. Điểm danh vào ngày học.")}</Card>
      ) : rows.length === 0 ? (
        <Card className="p-5 text-sm text-slate-600">{t("Lớp này chưa có học sinh đang học.")}</Card>
      ) : !canTake ? (
        <Card className="p-5 text-sm text-slate-600">{t("Giáo viên chỉ sửa điểm danh trong {n} ngày gần nhất. Vui lòng liên hệ quản trị viên.", { n: LESSON_BACKDATE_DAYS })}</Card>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-500">
            {lastSaved ? <>{t("Đã lưu lúc {time}", { time: schoolDateTime(lastSaved.at, timeZone) })}{lastSaved.by ? " " + t("bởi {name}", { name: lastSaved.by }) : ""}.</> : <span className="font-medium text-amber-700">{t("Chưa điểm danh buổi này. Mặc định tất cả có mặt, chỉ cần chọn các em vắng rồi bấm Lưu.")}</span>}
          </p>
          <AttendanceSheet
            key={l.session_id}
            classId={cls.class_id}
            date={l.date}
            sessionId={l.session_id}
            rows={rows.map((r) => ({ id: r.student.student_id, name: r.student.full_name, status: r.status, note: r.note }))}
          />
        </>
      )}
    </div>
  );
}
