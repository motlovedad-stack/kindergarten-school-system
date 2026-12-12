import type { Repositories } from "../repositories/types";
import type { Actor, SchoolClass, Student, StudentAttendance, StudentAttendanceStatus } from "../domain/types";
import { isAdminRole } from "../domain/permissions";
import { latestPerStudentDate } from "../domain/billing";
import { addDays, schoolDate } from "../domain/time";
import { newId } from "../domain/ids";
import { AuthorizationError, ValidationError } from "../errors";
import { parse, studentAttendanceSaveSchema } from "../validation/schemas";
import { assertCan, withLock } from "./util";
import { auditAdmin } from "./audit";
import { log } from "../logger";

/** Teachers may fix attendance up to this many days back; admins any past date. */
const TEACHER_BACKDATE_DAYS = 7;

export interface AttendanceSheetRow {
  student: Student;
  status: StudentAttendanceStatus;
  note: string;
  saved: boolean;
}

export function studentAttendanceService(repos: Repositories) {
  async function allowedClasses(actor: Actor): Promise<SchoolClass[]> {
    // Daily attendance is for kindergarten classes; course classes take attendance per lesson.
    const classes = (await repos.classes.list()).filter((c) => c.status === "active" && c.kind !== "course");
    const sorted = classes.sort((a, b) => a.class_name.localeCompare(b.class_name, "vi"));
    return isAdminRole(actor.role) ? sorted : sorted.filter((c) => c.assigned_teacher === actor.staff_id);
  }

  async function zone() {
    return (await repos.settings.get()).time_zone;
  }

  async function assertDateAllowed(actor: Actor, date: string, now: Date) {
    const today = schoolDate(now, await zone());
    if (date > today) throw new ValidationError("Không thể điểm danh cho ngày trong tương lai.");
    if (!isAdminRole(actor.role) && date < addDays(today, -TEACHER_BACKDATE_DAYS))
      throw new AuthorizationError(`Giáo viên chỉ sửa điểm danh trong ${TEACHER_BACKDATE_DAYS} ngày gần nhất. Vui lòng liên hệ quản trị viên.`);
  }

  return {
    allowedClasses,

    /** Students of a class with their status for the date. Unsaved students default to "present". */
    async sheet(actor: Actor, classId: string | undefined, date: string | undefined, now = new Date()) {
      assertCan(actor, "student_attendance:take");
      const classes = await allowedClasses(actor);
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : schoolDate(now, await zone());
      const cls = classes.find((c) => c.class_id === classId) ?? classes[0];
      if (!cls) return { classes, cls: null, date: day, rows: [] as AttendanceSheetRow[], lastSaved: null };
      const [students, records, staff] = await Promise.all([repos.students.list(), repos.studentAttendance.list(), repos.staff.list()]);
      const latest = latestPerStudentDate(records.filter((r) => r.date === day));
      const roster = students
        .filter((s) => s.class_id === cls.class_id && s.status === "active")
        .sort((a, b) => a.full_name.localeCompare(b.full_name, "vi"));
      const rows: AttendanceSheetRow[] = roster.map((s) => {
        const r = latest.get(`${s.student_id}|${day}`);
        return { student: s, status: r?.status ?? "present", note: r?.note ?? "", saved: !!r };
      });
      const savedRecs = [...latest.values()].filter((r) => r.class_id === cls.class_id);
      const last = savedRecs.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return {
        classes,
        cls,
        date: day,
        rows,
        lastSaved: last ? { at: last.updated_at, by: staff.find((s) => s.staff_id === last.marked_by)?.full_name ?? "" } : null,
      };
    },

    /** Upserts one row per (student, date). Only changed rows are written. */
    async save(actor: Actor, raw: unknown, now = new Date()) {
      assertCan(actor, "student_attendance:take");
      const input = parse(studentAttendanceSaveSchema, raw);
      await assertDateAllowed(actor, input.date, now);
      const cls = (await allowedClasses(actor)).find((c) => c.class_id === input.classId);
      if (!cls) throw new AuthorizationError("Bạn không phụ trách lớp này.");
      return withLock(`student-att:${input.classId}:${input.date}`, async () => {
        const students = await repos.students.list();
        const roster = new Map(students.filter((s) => s.class_id === cls.class_id).map((s) => [s.student_id, s]));
        for (const e of input.entries) if (!roster.has(e.studentId)) throw new ValidationError("Có học sinh không thuộc lớp này. Vui lòng tải lại trang.");
        const latest = latestPerStudentDate((await repos.studentAttendance.list({ fresh: true })).filter((r) => r.date === input.date));
        const ts = now.toISOString();
        const toCreate: StudentAttendance[] = [];
        let updated = 0;
        for (const e of input.entries) {
          const note = e.status === "present" ? "" : e.note;
          const existing = latest.get(`${e.studentId}|${input.date}`);
          if (!existing) {
            toCreate.push({ id: newId("SAT", now.getTime()), student_id: e.studentId, class_id: cls.class_id, date: input.date, status: e.status, note, marked_by: actor.staff_id, updated_at: ts });
          } else if (existing.status !== e.status || existing.note !== note || existing.class_id !== cls.class_id) {
            await repos.studentAttendance.update(existing.id, { status: e.status, note, class_id: cls.class_id, marked_by: actor.staff_id, updated_at: ts });
            updated++;
          }
        }
        await repos.studentAttendance.createMany(toCreate);
        const counts = { present: 0, excused_absent: 0, unexcused_absent: 0 };
        for (const e of input.entries) counts[e.status]++;
        if (toCreate.length || updated)
          await auditAdmin(repos, { entity_type: "student_attendance", entity_id: `${cls.class_id}:${input.date}`, action: "save", old: null, new: { created: toCreate.length, updated, ...counts }, by: actor.user_id });
        log.info("student_attendance.saved", { class_id: cls.class_id, date: input.date, created: toCreate.length, updated });
        return { created: toCreate.length, updated, counts };
      });
    },

    /** Today's head count across the school (admins). */
    async dailySummary(actor: Actor, date: string) {
      assertCan(actor, "billing:manage");
      const [students, records, classes] = await Promise.all([repos.students.list(), repos.studentAttendance.list(), repos.classes.list()]);
      const active = students.filter((s) => s.status === "active");
      const latest = latestPerStudentDate(records.filter((r) => r.date === date));
      const absent: { student: Student; className: string; status: StudentAttendanceStatus; note: string }[] = [];
      let present = 0, excused = 0, unexcused = 0, notTaken = 0;
      const clsName = new Map(classes.map((c) => [c.class_id, c.class_name]));
      for (const s of active) {
        const r = latest.get(`${s.student_id}|${date}`);
        if (!r) notTaken++;
        else if (r.status === "present") present++;
        else {
          if (r.status === "excused_absent") excused++;
          else unexcused++;
          absent.push({ student: s, className: clsName.get(s.class_id) ?? "", status: r.status, note: r.note });
        }
      }
      const classesTaken = new Set([...latest.values()].map((r) => r.class_id));
      const classesPending = classes.filter((c) => c.status === "active" && !classesTaken.has(c.class_id) && active.some((s) => s.class_id === c.class_id));
      return { total: active.length, present, excused, unexcused, notTaken, absent, classesPending };
    },
  };
}
