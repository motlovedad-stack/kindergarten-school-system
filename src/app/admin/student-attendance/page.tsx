import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader } from "@/components/ui";
import { vnDate, vnDateTime } from "@/lib/domain/time";
import { isAdminRole } from "@/lib/domain/permissions";
import { AttendanceSheet } from "./sheet";
import { Filters } from "./filters";

export const metadata = { title: "Điểm danh học sinh" };

export default async function StudentAttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor("student_attendance:take");
  const sp = await searchParams;
  const s = await services().studentAttendance.sheet(actor, sp.class, sp.date);
  const today = vnDate();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Điểm danh học sinh" subtitle={s.cls ? `${s.cls.class_name} · ${s.rows.length} bé` : undefined} />
      {s.classes.length === 0 ? (
        <Card className="p-5 text-sm text-slate-600">
          {isAdminRole(actor.role) ? (
            <>Chưa có lớp nào. <Link className="font-medium text-brand-700" href="/admin/classes">Tạo lớp học</Link> trước.</>
          ) : (
            <>Bạn chưa được phân công lớp nào. Vui lòng liên hệ quản trị viên.</>
          )}
        </Card>
      ) : (
        <>
          <Filters classes={s.classes.map((c) => ({ id: c.class_id, name: c.class_name }))} classId={s.cls!.class_id} date={s.date} today={today} />
          <p className="mb-3 text-sm text-slate-500">
            {s.lastSaved ? <>Đã lưu lúc {vnDateTime(s.lastSaved.at)}{s.lastSaved.by ? ` bởi ${s.lastSaved.by}` : ""}.</> : <span className="font-medium text-amber-700">Chưa điểm danh ngày này. Mặc định tất cả có mặt, chỉ cần chọn các bé vắng rồi bấm Lưu.</span>}
          </p>
          {s.rows.length === 0 ? (
            <Card className="p-5 text-sm text-slate-600">Lớp này chưa có học sinh đang học.</Card>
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
