import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card, PageHeader } from "@/components/ui";
import { schoolDate, schoolDateTime } from "@/lib/domain/time";
import { isAdminRole } from "@/lib/domain/permissions";
import { AttendanceSheet } from "./sheet";
import { Filters } from "./filters";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Điểm danh học sinh") };
}

export default async function StudentAttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("student_attendance:take");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const sp = await searchParams;
  const s = await services(actor).studentAttendance.sheet(actor, sp.class, sp.date);
  const today = schoolDate(new Date(), tz);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("Điểm danh học sinh")} subtitle={s.cls ? `${s.cls.class_name} · ${t("{n} bé", { n: s.rows.length })}` : undefined} />
      {s.classes.length === 0 ? (
        <Card className="p-5 text-sm text-slate-600">
          {isAdminRole(actor.role) ? (
            <>{t("Chưa có lớp nào.")} <Link className="font-medium text-brand-700" href="/admin/classes">{t("Tạo lớp học")}</Link> {t("trước.")}</>
          ) : (
            <>{t("Bạn chưa được phân công lớp nào. Vui lòng liên hệ quản trị viên.")}</>
          )}
        </Card>
      ) : (
        <>
          <Filters classes={s.classes.map((c) => ({ id: c.class_id, name: c.class_name }))} classId={s.cls!.class_id} date={s.date} today={today} />
          <p className="mb-3 text-sm text-slate-500">
            {s.lastSaved ? <>{t("Đã lưu lúc {time}", { time: schoolDateTime(s.lastSaved.at, tz) })}{s.lastSaved.by ? " " + t("bởi {name}", { name: s.lastSaved.by }) : ""}.</> : <span className="font-medium text-amber-700">{t("Chưa điểm danh ngày này. Mặc định tất cả có mặt, chỉ cần chọn các bé vắng rồi bấm Lưu.")}</span>}
          </p>
          {s.rows.length === 0 ? (
            <Card className="p-5 text-sm text-slate-600">{t("Lớp này chưa có học sinh đang học.")}</Card>
          ) : (
            <AttendanceSheet
              key={`${s.cls!.class_id}:${s.date}`}
              classId={s.cls!.class_id}
              date={s.date}
              rows={s.rows.map((r) => ({ id: r.student.student_id, name: r.student.full_name, status: r.status, note: r.note }))}
            />
          )}
        </>
      )}
    </div>
  );
}
