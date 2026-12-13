"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { saveCourseClassAction } from "@/app/actions/courses";
import { Button } from "@/components/ui";
import type { SchoolClass } from "@/lib/domain/types";

type Option = { id: string; name: string };

/** A class group of a course. A new class opens its own page, where the timetable and students are set. */
export function CourseClassForm({ c, courses, teachers, showPay = false }: { c?: SchoolClass; courses: Option[]; teachers: Option[]; showPay?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [state, action, pending] = useActionState(saveCourseClassAction.bind(null, c?.class_id ?? null), null);
  useEffect(() => {
    if (!c && state?.ok && typeof state.data === "string") router.push(`/admin/courses/${state.data}`);
  }, [c, state, router]);
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-xs font-medium text-slate-600">{t("Tên lớp")}<input name="class_name" defaultValue={c?.class_name} className="field mt-1" required maxLength={60} placeholder={t("VD: A1 tối thứ 2-4")} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Khóa học")}
        <select name="course_id" defaultValue={c?.course_id ?? ""} className="field mt-1" required>
          <option value="">—</option>
          {courses.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Giáo viên")}
        <select name="assigned_teacher" defaultValue={c?.assigned_teacher ?? ""} className="field mt-1">
          <option value="">—</option>
          {teachers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Phòng")}<input name="room" defaultValue={c?.room} className="field mt-1" maxLength={40} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Sĩ số tối đa")}<input name="capacity" inputMode="numeric" defaultValue={c?.capacity ?? ""} className="field mt-1 tabular-nums" placeholder={t("Không giới hạn")} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Ngày khai giảng")}<input type="date" name="start_date" defaultValue={c?.start_date} className="field mt-1" /></label>
      <label className="text-xs font-medium text-slate-600">{t("Ngày kết thúc")}<input type="date" name="end_date" defaultValue={c?.end_date} className="field mt-1" /></label>
      <label className="text-xs font-medium text-slate-600">{t("Trạng thái")}
        <select name="status" defaultValue={c?.status ?? "active"} className="field mt-1"><option value="active">{t("Hoạt động")}</option><option value="inactive">{t("Ngừng")}</option></select>
      </label>
      {showPay ? (
        <label className="text-xs font-medium text-slate-600">{t("Lương mỗi buổi cho giáo viên lớp này")}<input name="teacher_session_rate" inputMode="numeric" defaultValue={c?.teacher_session_rate ?? ""} className="field mt-1 tabular-nums" placeholder={t("Theo lương buổi của giáo viên")} /></label>
      ) : (
        c?.teacher_session_rate != null && <input type="hidden" name="teacher_session_rate" value={c.teacher_session_rate} />
      )}
      <div className="lg:col-span-4">
        <Button disabled={pending} variant={c ? "secondary" : "primary"}>{c ? t("Lưu") : t("Tạo lớp")}</Button>
        {state && !state.ok && <p className="mt-2 text-sm text-rose-600">{state.error}</p>}
        {state?.ok && c && <p className="mt-2 text-sm text-emerald-700">{state.message}</p>}
      </div>
    </form>
  );
}
