"use server";

import { refresh } from "next/cache";
import { requireActor, runAction, services } from "@/lib/session";

/** Courses and timetable screens (docs/COURSES.md, step 3). Every service call checks the school's switch itself. */

const formObj = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
const text = (form: FormData, key: string, max = 500) => String(form.get(key) ?? "").slice(0, max);

export async function setCoursesEnabledAction(on: boolean, _prev: unknown, form: FormData) {
  return runAction("set_courses_enabled", async () => {
    const actor = await requireActor("settings:manage");
    await services(actor).settings.setCoursesEnabled(actor, on, text(form, "reason"));
    refresh();
  }, on ? "Đã bật khóa học cho trường." : "Đã tắt khóa học. Dữ liệu khóa học vẫn được giữ.");
}

export async function saveCourseAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_course", async () => {
    const actor = await requireActor("courses:manage");
    const c = await services(actor).courses.saveCourse(actor, id, formObj(form));
    refresh();
    return c.course_id;
  }, "Đã lưu khóa học.");
}

export async function saveCourseClassAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_course_class", async () => {
    const actor = await requireActor("courses:manage");
    const c = await services(actor).courses.saveCourseClass(actor, id, formObj(form));
    refresh();
    return c.class_id;
  }, "Đã lưu lớp.");
}

export async function saveScheduleAction(classId: string, id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_schedule", async () => {
    const actor = await requireActor("courses:manage");
    await services(actor).courses.saveSchedule(actor, classId, id, formObj(form));
    refresh();
  }, "Đã lưu lịch học.");
}

export async function endScheduleAction(id: string, _prev: unknown, form: FormData) {
  return runAction("end_schedule", async () => {
    const actor = await requireActor("courses:manage");
    const res = await services(actor).courses.endSchedule(actor, id, text(form, "last_date", 10));
    refresh();
    return res.cancelled;
  }, "Đã kết thúc lịch học. Các buổi sau ngày đó đã được hủy.");
}

export async function generateSessionsAction(classId: string, _prev: unknown, form: FormData) {
  return runAction("generate_sessions", async () => {
    const actor = await requireActor("courses:manage");
    const rows = await services(actor).courses.generateSessions(actor, classId, text(form, "from", 10), text(form, "to", 10));
    refresh();
    return rows.length;
  }, "Đã tạo các buổi học theo thời khóa biểu.");
}

export async function addSessionAction(classId: string, _prev: unknown, form: FormData) {
  return runAction("add_session", async () => {
    const actor = await requireActor("courses:manage");
    await services(actor).courses.addSession(actor, classId, formObj(form));
    refresh();
  }, "Đã thêm buổi học bù.");
}

export async function cancelSessionAction(id: string, _prev: unknown, form: FormData) {
  return runAction("cancel_session", async () => {
    const actor = await requireActor("courses:manage");
    await services(actor).courses.cancelSession(actor, id, text(form, "note", 200));
    refresh();
  }, "Đã hủy buổi học.");
}

export async function markHeldAction(id: string, _prev: unknown, form: FormData) {
  return runAction("mark_held", async () => {
    const actor = await requireActor("lessons:teach");
    await services(actor).courses.markHeld(actor, id, text(form, "note", 200));
    refresh();
  }, "Đã ghi nhận buổi học đã dạy.");
}

export async function enrollAction(_prev: unknown, form: FormData) {
  return runAction("enroll", async () => {
    const actor = await requireActor("courses:manage");
    await services(actor).courses.enroll(actor, formObj(form));
    refresh();
  }, "Đã ghi danh học sinh vào lớp.");
}

export async function setEnrollmentStatusAction(id: string, _prev: unknown, form: FormData) {
  return runAction("set_enrollment_status", async () => {
    const actor = await requireActor("courses:manage");
    await services(actor).courses.setEnrollmentStatus(actor, id, text(form, "status", 20), text(form, "end_date", 10));
    refresh();
  }, "Đã cập nhật ghi danh.");
}

export async function saveLessonAttendanceAction(payload: unknown) {
  return runAction("save_lesson_attendance", async () => {
    const actor = await requireActor("lessons:teach");
    const res = await services(actor).courses.saveLessonAttendance(actor, payload);
    refresh();
    return res;
  }, "Đã lưu điểm danh.");
}

/** Step 4 (fees): a per-course fee or a package of lessons, or a free make-up lesson, on the student's invoice for this month. */
export async function chargeEnrollmentAction(id: string, kind: "fee" | "free", _prev: unknown, _form: FormData) {
  return runAction("charge_enrollment", async () => {
    const actor = await requireActor("billing:manage");
    await services(actor).billing.chargeEnrollment(actor, id, kind === "free" ? "free" : "fee");
    refresh();
  }, kind === "free" ? "Đã tặng 1 buổi học bù." : "Đã thêm học phí vào hóa đơn tháng này.");
}

export async function setUnexcusedUsesSessionAction(on: boolean, _prev: unknown, _form: FormData) {
  return runAction("set_unexcused_uses_session", async () => {
    const actor = await requireActor("settings:manage");
    await services(actor).settings.setUnexcusedUsesSession(actor, on);
    refresh();
  }, "Đã lưu.");
}
