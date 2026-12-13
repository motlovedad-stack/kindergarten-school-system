"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import {
  addSessionAction, cancelSessionAction, chargeEnrollmentAction, endScheduleAction, enrollAction, generateSessionsAction, saveScheduleAction,
  setEnrollmentStatusAction,
} from "@/app/actions/courses";
import { Button } from "@/components/ui";
import type { ClassSchedule, EnrollmentStatus, FeePlan } from "@/lib/domain/courses";
import { ENROLLMENT_STATUSES } from "@/lib/domain/courses";
import { ENROLLMENT_STATUS_LABEL, WEEKDAY_LABEL } from "../labels";

type Option = { id: string; name: string };
type Result = { ok: true; message?: string; data?: unknown } | { ok: false; error: string } | null;

function Msg({ state, span = "" }: { state: Result; span?: string }) {
  if (!state) return null;
  return state.ok ? <p className={`text-sm text-emerald-700 ${span}`}>{state.message}</p> : <p className={`text-sm text-rose-600 ${span}`}>{state.error}</p>;
}

/** One weekly slot of the class, or a new one. */
export function ScheduleRow({ classId, s, teachers }: { classId: string; s?: ClassSchedule; teachers: Option[] }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveScheduleAction.bind(null, classId, s?.schedule_id ?? null), null);
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-3 lg:grid-cols-[1.2fr_1fr_1fr_1fr_1.6fr_1.2fr_auto]">
      <label className="text-xs font-medium text-slate-600">{t("Thứ")}
        <select name="weekday" defaultValue={s?.weekday ?? 1} className="field mt-1">
          {[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{t(WEEKDAY_LABEL[d])}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Bắt đầu")}<input type="time" name="start_time" defaultValue={s?.start_time ?? "18:00"} className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Kết thúc")}<input type="time" name="end_time" defaultValue={s?.end_time ?? "19:30"} className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Phòng")}<input name="room" defaultValue={s?.room} className="field mt-1" maxLength={40} placeholder={t("Phòng của lớp")} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Giáo viên")}
        <select name="teacher_id" defaultValue={s?.teacher_id ?? ""} className="field mt-1">
          <option value="">{t("Giáo viên của lớp")}</option>
          {teachers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Áp dụng từ")}<input type="date" name="valid_from" defaultValue={s?.valid_from} className="field mt-1" /></label>
      <input type="hidden" name="valid_to" value={s?.valid_to ?? ""} />
      <Button disabled={pending} variant={s ? "secondary" : "primary"}>{s ? t("Lưu") : t("Thêm")}</Button>
      <Msg state={state} span="lg:col-span-7" />
    </form>
  );
}

/** Ends a weekly slot after a date. Lessons after it that have not happened are cancelled. */
export function EndSchedule({ id, today }: { id: string; today: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(endScheduleAction.bind(null, id), null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 px-4 pb-4">
      <label className="text-xs font-medium text-slate-600">{t("Buổi cuối của lịch này")}<input type="date" name="last_date" defaultValue={today} className="field mt-1" required /></label>
      <Button disabled={pending} variant="secondary">{t("Kết thúc lịch")}</Button>
      <Msg state={state} span="w-full" />
    </form>
  );
}

export function GenerateForm({ classId, from, to }: { classId: string; from: string; to: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(generateSessionsAction.bind(null, classId), null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 p-4">
      <label className="text-xs font-medium text-slate-600">{t("Từ ngày")}<input type="date" name="from" defaultValue={from} className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Đến ngày")}<input type="date" name="to" defaultValue={to} className="field mt-1" required /></label>
      <Button disabled={pending}>{t("Tạo buổi học")}</Button>
      {state?.ok ? <p className="w-full text-sm text-emerald-700">{t("Đã tạo {n} buổi học mới.", { n: Number(state.data ?? 0) })}</p> : <Msg state={state} span="w-full" />}
    </form>
  );
}

export function AddLessonForm({ classId, teachers, today }: { classId: string; teachers: Option[]; today: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(addSessionAction.bind(null, classId), null);
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-3 lg:grid-cols-[1.3fr_1fr_1fr_1fr_1.5fr_2fr_auto]">
      <label className="text-xs font-medium text-slate-600">{t("Ngày")}<input type="date" name="date" defaultValue={today} className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Bắt đầu")}<input type="time" name="start_time" defaultValue="18:00" className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Kết thúc")}<input type="time" name="end_time" defaultValue="19:30" className="field mt-1" required /></label>
      <label className="text-xs font-medium text-slate-600">{t("Phòng")}<input name="room" className="field mt-1" maxLength={40} placeholder={t("Phòng của lớp")} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Giáo viên")}
        <select name="teacher_id" defaultValue="" className="field mt-1">
          <option value="">{t("Giáo viên của lớp")}</option>
          {teachers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Ghi chú")}<input name="note" className="field mt-1" maxLength={200} placeholder={t("VD: bù buổi nghỉ lễ")} /></label>
      <Button disabled={pending}>{t("Thêm buổi")}</Button>
      <Msg state={state} span="lg:col-span-7" />
    </form>
  );
}

export function CancelLesson({ id }: { id: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(cancelSessionAction.bind(null, id), null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input name="note" className="field w-40 py-1.5 text-sm" maxLength={200} placeholder={t("Lý do hủy")} />
      <Button disabled={pending} variant="secondary" className="py-1.5 text-sm">{t("Hủy buổi")}</Button>
      {state && !state.ok && <span className="text-sm text-rose-600">{state.error}</span>}
    </form>
  );
}

export function EnrollForm({ classId, students, today }: { classId: string; students: Option[]; today: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(enrollAction, null);
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-2 lg:grid-cols-[3fr_1.3fr_1.2fr_auto]">
      <input type="hidden" name="class_id" value={classId} />
      <label className="text-xs font-medium text-slate-600">{t("Học sinh")}
        <select name="student_id" defaultValue="" className="field mt-1" required>
          <option value="">—</option>
          {students.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Bắt đầu học từ")}<input type="date" name="start_date" defaultValue={today} className="field mt-1" /></label>
      <label className="text-xs font-medium text-slate-600">{t("Giá riêng")}<input name="price_override" inputMode="numeric" className="field mt-1 tabular-nums" placeholder={t("Giá khóa học")} /></label>
      <Button disabled={pending}>{t("Ghi danh")}</Button>
      <Msg state={state} span="lg:col-span-4" />
    </form>
  );
}

export function EnrollmentStatusForm({ id, status }: { id: string; status: EnrollmentStatus }) {
  const t = useT();
  const [state, action, pending] = useActionState(setEnrollmentStatusAction.bind(null, id), null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <select name="status" defaultValue={status} className="field w-40 py-1.5 text-sm">
        {ENROLLMENT_STATUSES.map((s) => <option key={s} value={s}>{t(ENROLLMENT_STATUS_LABEL[s])}</option>)}
      </select>
      <Button disabled={pending} variant="secondary" className="py-1.5 text-sm">{t("Cập nhật")}</Button>
      {state && !state.ok && <span className="text-sm text-rose-600">{state.error}</span>}
    </form>
  );
}

/** Course fees for one student in the class (step 4): bill a per-course fee once, sell a package, give a free make-up lesson. */
export function EnrollmentFee({ id, plan, billed, left }: { id: string; plan: FeePlan; billed: boolean; left: number | null }) {
  const t = useT();
  const [feeState, feeAction, feePending] = useActionState(chargeEnrollmentAction.bind(null, id, "fee"), null);
  const [freeState, freeAction, freePending] = useActionState(chargeEnrollmentAction.bind(null, id, "free"), null);
  if (plan !== "per_course" && plan !== "package") return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {plan === "package" && left != null && (
        <span className={left <= 0 ? "font-semibold text-rose-700" : left <= 2 ? "font-semibold text-amber-700" : "text-slate-600"}>{t("còn {n} buổi", { n: left })}</span>
      )}
      {plan === "per_course" && billed ? (
        <span className="text-slate-500">{t("Đã tính học phí")}</span>
      ) : (
        <form action={feeAction}><Button disabled={feePending} variant="secondary" className="py-1.5 text-sm">{plan === "package" ? t("Bán thêm gói") : t("Tính học phí khóa")}</Button></form>
      )}
      {plan === "package" && <form action={freeAction}><Button disabled={freePending} variant="secondary" className="py-1.5 text-sm">{t("Tặng 1 buổi bù")}</Button></form>}
      <Msg state={feeState} />
      <Msg state={freeState} />
    </div>
  );
}
