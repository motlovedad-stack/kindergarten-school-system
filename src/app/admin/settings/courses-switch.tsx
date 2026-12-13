"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { setCoursesEnabledAction, setUnexcusedUsesSessionAction } from "@/app/actions/courses";
import { Alert, Button, Card } from "@/components/ui";

/** The per-school courses switch (docs/COURSES.md). Off: the menu hides courses and the timetable; data is kept. */
export function CoursesSwitch({ on, unexcusedUsesLesson = true }: { on: boolean; unexcusedUsesLesson?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(setCoursesEnabledAction.bind(null, !on), null);
  const [uState, uAction, uPending] = useActionState(setUnexcusedUsesSessionAction.bind(null, !unexcusedUsesLesson), null);
  return (
    <Card className="mt-6 p-5">
      <h2 className="text-base font-semibold text-slate-900">{t("Khóa học và thời khóa biểu")}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {on
          ? t("Đang bật. Menu có mục Khóa học và Thời khóa biểu. Lớp mẫu giáo, điểm danh hằng ngày và học phí vẫn như cũ.")
          : t("Đang tắt. Bật lên nếu trường dạy theo khóa học (ví dụ trung tâm tiếng Anh): lớp theo khóa, lịch học hằng tuần, điểm danh từng buổi.")}
      </p>
      <form action={action} className="mt-4 flex flex-wrap items-end gap-2">
        <label className="min-w-56 flex-1 text-xs font-medium text-slate-600">{t("Lý do (không bắt buộc)")}<input name="reason" className="field mt-1" maxLength={500} /></label>
        <Button disabled={pending} variant={on ? "secondary" : "primary"}>{on ? t("Tắt khóa học") : t("Bật khóa học")}</Button>
      </form>
      {state && <div className="mt-3"><Alert tone={state.ok ? "green" : "red"}>{state.ok ? state.message : state.error}</Alert></div>}
      {on && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-800">{t("Vắng không phép có trừ buổi học không?")}</p>
          <p className="mt-1 text-sm text-slate-600">
            {unexcusedUsesLesson
              ? t("Có: vắng không phép vẫn tính là đã dùng một buổi của gói, và tính tiền với khóa thu theo buổi. Vắng có phép thì không.")
              : t("Không: chỉ buổi có mặt mới tính là đã dùng. Vắng có phép hay không phép đều không trừ.")}
          </p>
          <form action={uAction} className="mt-3 flex flex-wrap items-center gap-2">
            <Button disabled={uPending} variant="secondary">{unexcusedUsesLesson ? t("Đổi thành: không trừ") : t("Đổi thành: có trừ")}</Button>
            {uState && !uState.ok && <span className="text-sm text-rose-600">{uState.error}</span>}
          </form>
        </div>
      )}
    </Card>
  );
}
