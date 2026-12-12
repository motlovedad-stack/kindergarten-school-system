import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Badge, Card, PageHeader } from "@/components/ui";
import { addDays, schoolDate } from "@/lib/domain/time";
import { isAdminRole } from "@/lib/domain/permissions";
import { isoWeekday } from "@/lib/services/course-service";
import { CoursesOff } from "../courses/off";
import { SESSION_STATUS_LABEL, SESSION_STATUS_TONE, WEEKDAY_LABEL } from "../courses/labels";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Thời khóa biểu") };
}

const mondayOf = (date: string) => addDays(date, 1 - isoWeekday(date));

/** The week's lessons, day by day. Admins see every class; a teacher sees the classes they teach. */
export default async function TimetablePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("lessons:teach");
  const svc = services(actor);
  const admin = isAdminRole(actor.role);
  if (!(await svc.courses.enabled())) return (<><PageHeader title={t("Thời khóa biểu")} /><CoursesOff admin={admin} /></>);
  const { timeZone } = await schoolLocale(actor.school_id);
  const today = schoolDate(new Date(), timeZone);
  const sp = await searchParams;
  const week = mondayOf(sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today);
  const end = addDays(week, 6);
  const [lessons, classes, staff] = await Promise.all([
    svc.courses.timetable(actor, week, end),
    svc.repos.classes.list(),
    svc.repos.staff.list(),
  ]);
  const className = new Map(classes.map((c) => [c.class_id, c.class_name]));
  const staffName = new Map(staff.map((s) => [s.staff_id, s.full_name]));
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(week, i));
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t("Thời khóa biểu")}
        subtitle={t("Tuần {from} đến {to}", { from: week, to: end })}
        actions={
          <>
            <Link className="rounded-lg px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50" href={`/admin/timetable?week=${addDays(week, -7)}`}>{t("← Tuần trước")}</Link>
            <Link className="rounded-lg px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50" href="/admin/timetable">{t("Tuần này")}</Link>
            <Link className="rounded-lg px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50" href={`/admin/timetable?week=${addDays(week, 7)}`}>{t("Tuần sau →")}</Link>
          </>
        }
      />
      {lessons.length === 0 ? (
        <Card className="p-5 text-sm text-slate-600">
          {admin ? t("Tuần này chưa có buổi học nào. Mở một lớp trong mục Khóa học để thêm lịch và tạo buổi học.") : t("Tuần này bạn không có buổi dạy nào.")}
        </Card>
      ) : (
        <div className="space-y-4">
          {days.map((d) => {
            const items = lessons.filter((l) => l.date === d);
            if (!items.length) return null;
            return (
              <Card key={d} className="divide-y divide-slate-100">
                <p className={`px-4 py-2 text-sm font-semibold ${d === today ? "text-brand-700" : "text-slate-700"}`}>
                  {t(WEEKDAY_LABEL[isoWeekday(d)])} {d}{d === today ? ` · ${t("Hôm nay")}` : ""}
                </p>
                {items.map((l) => (
                  <Link key={l.session_id} href={`/admin/timetable/${l.session_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-slate-50">
                    <span className="w-24 font-semibold tabular-nums text-slate-900">{l.start_time}-{l.end_time}</span>
                    <span className="min-w-36 font-medium text-slate-900">{className.get(l.class_id) ?? l.class_id}</span>
                    <span className="text-slate-600">{l.room}</span>
                    <span className="text-slate-600">{l.teacher_id ? staffName.get(l.teacher_id) ?? "" : ""}</span>
                    <span className="ml-auto"><Badge tone={SESSION_STATUS_TONE[l.status]}>{t(SESSION_STATUS_LABEL[l.status])}</Badge></span>
                  </Link>
                ))}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
