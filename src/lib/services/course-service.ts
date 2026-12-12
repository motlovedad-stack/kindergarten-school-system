import type { Repositories } from "../repositories/types";
import type { Actor, SchoolClass, Student, StudentAttendance, StudentAttendanceStatus } from "../domain/types";
import type { ClassSchedule, ClassSession, Course, Enrollment, EnrollmentStatus } from "../domain/courses";
import { newId, ID_PREFIX } from "../domain/ids";
import { isAdminRole } from "../domain/permissions";
import { addDays, schoolDate } from "../domain/time";
import { NotFoundError } from "../repositories/driver";
import { AppError, AuthorizationError, ConflictError, ValidationError } from "../errors";
import {
  courseClassSchema, courseSchema, dateRangeSchema, enrollmentSchema, enrollmentStatusSchema, lessonAttendanceSaveSchema, parse,
  scheduleSchema, sessionAddSchema,
} from "../validation/schemas";
import { assertCan, diff, withLock } from "./util";
import { auditAdmin } from "./audit";

/** The longest stretch of lessons made from the timetable in one go. */
export const MAX_GENERATE_DAYS = 190;
/** Teachers may fix a lesson's attendance up to this many days after it; admins any past lesson. Same as daily attendance. */
export const LESSON_BACKDATE_DAYS = 7;

export interface LessonSheetRow {
  student: Student;
  status: StudentAttendanceStatus;
  note: string;
  saved: boolean;
}

export class CoursesOffError extends AppError {
  constructor() {
    super("Trường chưa bật tính năng khóa học.", "courses_off");
    this.name = "CoursesOffError";
  }
}

/** 1 = Monday ... 7 = Sunday, for a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;
/** Two date ranges, where "" means open-ended. */
const datesOverlap = (aFrom: string, aTo: string, bFrom: string, bTo: string) =>
  (!aTo || !bFrom || bFrom <= aTo) && (!bTo || !aFrom || aFrom <= bTo);
const later = (...d: string[]) => d.filter(Boolean).sort().reverse()[0] ?? "";
const earlier = (...d: string[]) => d.filter(Boolean).sort()[0] ?? "";
const isCourseClass = (c: SchoolClass) => c.kind === "course";
const OPEN_ENROLLMENT: EnrollmentStatus[] = ["active", "paused"];

/**
 * Courses, class groups, the weekly timetable, lessons and enrollments (docs/COURSES.md).
 * Every call needs the school's courses switch on; kindergarten screens never call this.
 * Kindergarten (homeroom) classes keep their students in students.class_id; course classes use enrollments.
 */
export function courseService(repos: Repositories) {
  async function settings() {
    const s = await repos.settings.get();
    if (!s.courses_enabled) throw new CoursesOffError();
    return s;
  }
  async function today() {
    return schoolDate(new Date(), (await settings()).time_zone);
  }
  async function getClass(classId: string) {
    const c = await repos.classes.findById(classId);
    if (!c) throw new NotFoundError("Lớp");
    return c;
  }
  async function getCourseClass(classId: string) {
    const c = await getClass(classId);
    if (!isCourseClass(c)) throw new ValidationError("Lớp này là lớp mẫu giáo, không thuộc khóa học nào.");
    return c;
  }
  async function assertTeacher(staffId: string) {
    if (!staffId) return;
    const t = await repos.staff.findById(staffId);
    if (!t || t.employment_status !== "active") throw new ValidationError("Giáo viên không tồn tại hoặc đã nghỉ.");
  }
  /** Same idea as app_private.teaches_class_any in the database rules. */
  async function teaches(actor: Actor, cls: SchoolClass) {
    const me = actor.staff_id;
    if (!me) return false;
    if (cls.assigned_teacher === me) return true;
    if ((await repos.classSchedules.list()).some((s) => s.class_id === cls.class_id && s.teacher_id === me)) return true;
    return (await repos.classSessions.list()).some((s) => s.class_id === cls.class_id && s.teacher_id === me);
  }
  async function assertCanSeeClass(actor: Actor, cls: SchoolClass) {
    assertCan(actor, "lessons:teach");
    if (isAdminRole(actor.role)) return;
    if (!(await teaches(actor, cls))) throw new AuthorizationError();
  }
  async function getSession(sessionId: string) {
    const s = await repos.classSessions.findById(sessionId);
    if (!s) throw new NotFoundError("Buổi học");
    return s;
  }
  /** The lesson's own teacher, anyone who teaches its class, or an admin. */
  async function assertCanSeeLesson(actor: Actor, s: ClassSession, cls: SchoolClass) {
    assertCan(actor, "lessons:teach");
    if (isAdminRole(actor.role)) return;
    if (s.teacher_id && s.teacher_id === actor.staff_id) return;
    if (!(await teaches(actor, cls))) throw new AuthorizationError();
  }
  /** Lesson marks by student, latest first wins. */
  function latestForLesson(rows: StudentAttendance[], sessionId: string) {
    const map = new Map<string, StudentAttendance>();
    for (const r of rows)
      if (r.session_id === sessionId) {
        const cur = map.get(r.student_id);
        if (!cur || r.updated_at > cur.updated_at) map.set(r.student_id, r);
      }
    return map;
  }
  /** Another weekly slot that has the same teacher, or the same room, at an overlapping time. */
  async function findClash(cls: SchoolClass, slot: Omit<ClassSchedule, "created_at" | "updated_at">) {
    const classes = new Map((await repos.classes.list()).map((c) => [c.class_id, c]));
    const teacherOf = (s: Pick<ClassSchedule, "teacher_id" | "class_id">) => s.teacher_id || classes.get(s.class_id)?.assigned_teacher || "";
    const roomOf = (s: Pick<ClassSchedule, "room" | "class_id">) => s.room || classes.get(s.class_id)?.room || "";
    const myTeacher = slot.teacher_id || cls.assigned_teacher;
    const myRoom = slot.room || cls.room || "";
    const now = await today();
    for (const other of await repos.classSchedules.list()) {
      if (other.schedule_id === slot.schedule_id || other.weekday !== slot.weekday) continue;
      if (classes.get(other.class_id)?.status !== "active") continue;
      if (other.valid_to && other.valid_to < now) continue;
      if (!overlaps(slot.start_time, slot.end_time, other.start_time, other.end_time)) continue;
      if (!datesOverlap(slot.valid_from, slot.valid_to, other.valid_from, other.valid_to)) continue;
      const name = classes.get(other.class_id)?.class_name ?? other.class_id;
      if (myTeacher && teacherOf(other) === myTeacher) return `Giáo viên đã có lịch dạy lớp ${name} vào giờ này.`;
      if (myRoom && roomOf(other) === myRoom) return `Phòng ${myRoom} đã có lớp ${name} vào giờ này.`;
    }
    return null;
  }
  async function openEnrollments(classId: string) {
    return (await repos.enrollments.list({ fresh: true })).filter((e) => e.class_id === classId && OPEN_ENROLLMENT.includes(e.status));
  }

  return {
    /** Whether this school has courses switched on. Safe to call from any screen. */
    async enabled() {
      return (await repos.settings.get()).courses_enabled;
    },

    // ---- Courses ----
    async listCourses(actor: Actor, f: { status?: string } = {}) {
      assertCan(actor, "lessons:teach");
      await settings();
      let rows = await repos.courses.list();
      if (f.status) rows = rows.filter((c) => c.status === f.status);
      return rows.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    },
    async saveCourse(actor: Actor, id: string | null, raw: unknown) {
      assertCan(actor, "courses:manage");
      await settings();
      const input = parse(courseSchema, raw);
      const ts = new Date().toISOString();
      if (!id) {
        const c: Course = { course_id: newId(ID_PREFIX.course), ...input, created_at: ts, updated_at: ts };
        await repos.courses.create(c);
        await auditAdmin(repos, { entity_type: "course", entity_id: c.course_id, action: "create", old: null, new: c, by: actor.user_id });
        return c;
      }
      const current = await repos.courses.findById(id);
      if (!current) throw new NotFoundError("Khóa học");
      const updated = await repos.courses.update(id, { ...input, updated_at: ts });
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "course", entity_id: id, action: "update", old: d.old, new: d.new, by: actor.user_id });
      return updated;
    },

    // ---- Class groups of a course ----
    async listCourseClasses(actor: Actor, f: { courseId?: string } = {}) {
      assertCan(actor, "lessons:teach");
      await settings();
      let rows = (await repos.classes.list()).filter(isCourseClass);
      if (f.courseId) rows = rows.filter((c) => c.course_id === f.courseId);
      if (!isAdminRole(actor.role)) {
        const mine = [];
        for (const c of rows) if (await teaches(actor, c)) mine.push(c);
        rows = mine;
      }
      return rows.sort((a, b) => a.class_name.localeCompare(b.class_name, "vi"));
    },
    async saveCourseClass(actor: Actor, id: string | null, raw: unknown) {
      assertCan(actor, "courses:manage");
      await settings();
      const input = parse(courseClassSchema, raw);
      const course = await repos.courses.findById(input.course_id);
      if (!course) throw new ValidationError("Khóa học không tồn tại.");
      await assertTeacher(input.assigned_teacher);
      if (!id) {
        if (course.status !== "active") throw new ValidationError("Khóa học đã lưu trữ.");
        // Kindergarten fee fields stay 0: course fees come from the course (step 4).
        const c: SchoolClass = { class_id: newId(ID_PREFIX.class), ...input, kind: "course", age_group: "", default_tuition_fee: 0, default_meal_fee_per_day: 0 };
        await repos.classes.create(c);
        await auditAdmin(repos, { entity_type: "class", entity_id: c.class_id, action: "create", old: null, new: c, by: actor.user_id });
        return c;
      }
      const current = await getCourseClass(id);
      if (input.capacity != null && (await openEnrollments(id)).length > input.capacity)
        throw new ValidationError("Sĩ số nhỏ hơn số học sinh đang học trong lớp.");
      const updated = await repos.classes.update(id, input);
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "class", entity_id: id, action: "update", old: d.old, new: d.new, by: actor.user_id });
      return updated;
    },

    // ---- Weekly timetable ----
    async listSchedules(actor: Actor, classId: string) {
      await settings();
      await assertCanSeeClass(actor, await getClass(classId));
      return (await repos.classSchedules.list())
        .filter((s) => s.class_id === classId)
        .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
    },
    async saveSchedule(actor: Actor, classId: string, id: string | null, raw: unknown) {
      assertCan(actor, "courses:manage");
      await settings();
      const cls = await getClass(classId);
      const input = parse(scheduleSchema, raw);
      await assertTeacher(input.teacher_id);
      const current = id ? await repos.classSchedules.findById(id) : undefined;
      if (id && (!current || current.class_id !== classId)) throw new NotFoundError("Lịch học");
      const slot = { schedule_id: id ?? newId(ID_PREFIX.schedule), class_id: classId, ...input };
      const clash = await findClash(cls, slot);
      if (clash) throw new ConflictError(clash);
      const ts = new Date().toISOString();
      if (!current) {
        const s: ClassSchedule = { ...slot, created_at: ts, updated_at: ts };
        await repos.classSchedules.create(s);
        await auditAdmin(repos, { entity_type: "class_schedule", entity_id: s.schedule_id, action: "create", old: null, new: s, by: actor.user_id });
        return s;
      }
      // Lessons already made keep their time; only lessons made from now on follow the change.
      const updated = await repos.classSchedules.update(current.schedule_id, { ...input, updated_at: ts });
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "class_schedule", entity_id: current.schedule_id, action: "update", old: d.old, new: d.new, by: actor.user_id });
      return updated;
    },
    /** Ends a weekly slot after `lastDate` (nothing can be deleted). Its lessons after that date are cancelled. */
    async endSchedule(actor: Actor, scheduleId: string, lastDate: string) {
      assertCan(actor, "courses:manage");
      await settings();
      const { from: last } = parse(dateRangeSchema, { from: lastDate, to: lastDate });
      const current = await repos.classSchedules.findById(scheduleId);
      if (!current) throw new NotFoundError("Lịch học");
      if (current.valid_from && last < current.valid_from) throw new ValidationError("Ngày kết thúc phải sau ngày bắt đầu của lịch.");
      const ts = new Date().toISOString();
      const updated = await repos.classSchedules.update(scheduleId, { valid_to: last, updated_at: ts });
      let cancelled = 0;
      for (const s of await repos.classSessions.list({ fresh: true }))
        if (s.schedule_id === scheduleId && s.date > last && s.status === "scheduled") {
          await repos.classSessions.update(s.session_id, { status: "cancelled", note: s.note || "Lịch học đã kết thúc", updated_at: ts });
          cancelled++;
        }
      await auditAdmin(repos, { entity_type: "class_schedule", entity_id: scheduleId, action: "end", old: { valid_to: current.valid_to }, new: { valid_to: last, cancelled_lessons: cancelled }, by: actor.user_id });
      return { schedule: updated, cancelled };
    },

    // ---- Lessons ----
    /**
     * Makes the lessons of a class from its weekly timetable for the dates from..to (both included).
     * Running it again, or for overlapping dates, adds nothing twice: a slot makes at most one lesson per date.
     */
    async generateSessions(actor: Actor, classId: string, from: string, to: string) {
      assertCan(actor, "courses:manage");
      await settings();
      const range = parse(dateRangeSchema, { from, to });
      if (addDays(range.from, MAX_GENERATE_DAYS) < range.to) throw new ValidationError(`Tối đa ${MAX_GENERATE_DAYS} ngày mỗi lần.`);
      const cls = await getClass(classId);
      if (cls.status !== "active") throw new ValidationError("Lớp đã ngừng hoạt động.");
      return withLock(`sessions:${classId}`, async () => {
        const slots = (await repos.classSchedules.list({ fresh: true })).filter((s) => s.class_id === classId);
        const existing = new Set(
          (await repos.classSessions.list({ fresh: true })).filter((s) => s.schedule_id).map((s) => `${s.schedule_id}|${s.date}`),
        );
        const ts = new Date().toISOString();
        const rows: ClassSession[] = [];
        for (const slot of slots) {
          const start = later(range.from, slot.valid_from, cls.start_date ?? "");
          const end = earlier(range.to, slot.valid_to, cls.end_date ?? "");
          if (!start || !end || start > end) continue;
          for (let d = start; d <= end; d = addDays(d, 1)) {
            if (isoWeekday(d) !== slot.weekday || existing.has(`${slot.schedule_id}|${d}`)) continue;
            rows.push({
              session_id: newId(ID_PREFIX.session), class_id: classId, schedule_id: slot.schedule_id, date: d,
              start_time: slot.start_time, end_time: slot.end_time, room: slot.room || cls.room || "",
              // The database lets a teacher mark only lessons that name them, so name the class teacher when the slot has none.
              teacher_id: slot.teacher_id || cls.assigned_teacher, status: "scheduled", note: "", held_at: "",
              created_at: ts, updated_at: ts,
            });
          }
        }
        rows.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
        await repos.classSessions.createMany(rows);
        if (rows.length)
          await auditAdmin(repos, { entity_type: "class_session", entity_id: classId, action: "generate", old: null, new: { from: range.from, to: range.to, lessons: rows.length }, by: actor.user_id });
        return rows;
      });
    },
    /** A lesson added by hand: a make-up or extra lesson. */
    async addSession(actor: Actor, classId: string, raw: unknown) {
      assertCan(actor, "courses:manage");
      await settings();
      const cls = await getClass(classId);
      const input = parse(sessionAddSchema, raw);
      await assertTeacher(input.teacher_id);
      const ts = new Date().toISOString();
      const s: ClassSession = {
        session_id: newId(ID_PREFIX.session), class_id: classId, schedule_id: "", ...input,
        room: input.room || cls.room || "", teacher_id: input.teacher_id || cls.assigned_teacher,
        status: "makeup", held_at: "", created_at: ts, updated_at: ts,
      };
      await repos.classSessions.create(s);
      await auditAdmin(repos, { entity_type: "class_session", entity_id: s.session_id, action: "create", old: null, new: s, by: actor.user_id });
      return s;
    },
    async cancelSession(actor: Actor, sessionId: string, note: string) {
      assertCan(actor, "courses:manage");
      await settings();
      const s = await repos.classSessions.findById(sessionId);
      if (!s) throw new NotFoundError("Buổi học");
      if (s.status !== "scheduled" && s.status !== "makeup") throw new ValidationError("Chỉ hủy được buổi học chưa diễn ra.");
      const updated = await repos.classSessions.update(sessionId, { status: "cancelled", note: note.trim().slice(0, 200), updated_at: new Date().toISOString() });
      await auditAdmin(repos, { entity_type: "class_session", entity_id: sessionId, action: "cancel", old: { status: s.status }, new: { status: "cancelled" }, by: actor.user_id, reason: note });
      return updated;
    },
    /** The teacher of a lesson (or an admin) marks it as held. Same limits as the database rule for teachers. */
    async markHeld(actor: Actor, sessionId: string, note = "") {
      assertCan(actor, "lessons:teach");
      await settings();
      const s = await repos.classSessions.findById(sessionId);
      if (!s) throw new NotFoundError("Buổi học");
      if (!isAdminRole(actor.role) && (!s.teacher_id || s.teacher_id !== actor.staff_id)) throw new AuthorizationError();
      if (s.status !== "scheduled" && s.status !== "makeup") throw new ValidationError("Buổi học này đã được đánh dấu hoặc đã hủy.");
      const ts = new Date().toISOString();
      return repos.classSessions.update(sessionId, { status: "held", note: note.trim().slice(0, 200) || s.note, held_at: ts, updated_at: ts });
    },
    /**
     * Lessons between from and to. Admins see every lesson; a teacher sees the lessons of the classes they teach.
     * Optional filters: one class, one teacher.
     */
    async timetable(actor: Actor, from: string, to: string, f: { classId?: string; teacherId?: string } = {}) {
      assertCan(actor, "lessons:teach");
      await settings();
      const range = parse(dateRangeSchema, { from, to });
      let rows = (await repos.classSessions.list()).filter((s) => s.date >= range.from && s.date <= range.to);
      if (f.classId) rows = rows.filter((s) => s.class_id === f.classId);
      if (f.teacherId) rows = rows.filter((s) => s.teacher_id === f.teacherId);
      if (!isAdminRole(actor.role)) {
        const classes = new Map((await repos.classes.list()).map((c) => [c.class_id, c]));
        const mine = new Set<string>();
        for (const id of new Set(rows.map((s) => s.class_id))) {
          const c = classes.get(id);
          if (c && (await teaches(actor, c))) mine.add(id);
        }
        rows = rows.filter((s) => s.teacher_id === actor.staff_id || mine.has(s.class_id));
      }
      return rows.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    },

    /** A course class with its course, for its page. */
    async courseClass(actor: Actor, classId: string) {
      assertCan(actor, "courses:manage");
      await settings();
      const cls = await getCourseClass(classId);
      return { cls, course: (await repos.courses.findById(cls.course_id ?? "")) ?? null };
    },
    /** One lesson and its class, for whoever may see it. */
    async lesson(actor: Actor, sessionId: string) {
      await settings();
      const session = await getSession(sessionId);
      const cls = await getClass(session.class_id);
      await assertCanSeeLesson(actor, session, cls);
      return { session, cls };
    },

    // ---- Attendance per lesson ----
    /**
     * Who is in the lesson and their mark. Students now enrolled (active), plus anyone already marked for it.
     * Unsaved students default to "present", as on the daily sheet.
     */
    async lessonSheet(actor: Actor, sessionId: string) {
      await settings();
      const session = await getSession(sessionId);
      const cls = await getClass(session.class_id);
      await assertCanSeeLesson(actor, session, cls);
      const [students, records, staff] = await Promise.all([repos.students.list(), repos.studentAttendance.list(), repos.staff.list()]);
      const byId = new Map(students.map((x) => [x.student_id, x]));
      const marks = latestForLesson(records, sessionId);
      const ids = new Set<string>();
      if (isCourseClass(cls)) {
        for (const e of await openEnrollments(cls.class_id))
          if (e.status === "active" && (!e.start_date || e.start_date <= session.date)) ids.add(e.student_id);
      } else {
        for (const x of students) if (x.class_id === cls.class_id && x.status === "active") ids.add(x.student_id);
      }
      for (const id of marks.keys()) ids.add(id);
      const rows: LessonSheetRow[] = [...ids]
        .flatMap((id) => {
          const student = byId.get(id);
          if (!student) return [];
          const m = marks.get(id);
          return [{ student, status: m?.status ?? "present", note: m?.note ?? "", saved: !!m }];
        })
        .sort((a, b) => a.student.full_name.localeCompare(b.student.full_name, "vi"));
      const last = [...marks.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return {
        session,
        cls,
        rows,
        lastSaved: last ? { at: last.updated_at, by: staff.find((x) => x.staff_id === last.marked_by)?.full_name ?? "" } : null,
      };
    },
    /** Saves the marks of one lesson. One row per (student, lesson); only changed rows are written. */
    async saveLessonAttendance(actor: Actor, raw: unknown, now = new Date()) {
      const input = parse(lessonAttendanceSaveSchema, raw);
      const st = await settings();
      const session = await getSession(input.sessionId);
      const cls = await getClass(session.class_id);
      await assertCanSeeLesson(actor, session, cls);
      if (session.status === "cancelled") throw new ValidationError("Buổi học đã hủy, không cần điểm danh.");
      const day = schoolDate(now, st.time_zone);
      if (session.date > day) throw new ValidationError("Không thể điểm danh cho buổi học chưa diễn ra.");
      if (!isAdminRole(actor.role) && session.date < addDays(day, -LESSON_BACKDATE_DAYS))
        throw new AuthorizationError(`Giáo viên chỉ sửa điểm danh trong ${LESSON_BACKDATE_DAYS} ngày gần nhất. Vui lòng liên hệ quản trị viên.`);
      return withLock(`lesson-att:${session.session_id}`, async () => {
        const allowed = new Set<string>();
        if (isCourseClass(cls)) for (const e of await openEnrollments(cls.class_id)) allowed.add(e.student_id);
        else for (const x of await repos.students.list()) if (x.class_id === cls.class_id) allowed.add(x.student_id);
        const marks = latestForLesson(await repos.studentAttendance.list({ fresh: true }), session.session_id);
        for (const id of marks.keys()) allowed.add(id);
        for (const e of input.entries) if (!allowed.has(e.studentId)) throw new ValidationError("Có học sinh không thuộc lớp này. Vui lòng tải lại trang.");
        const ts = now.toISOString();
        const toCreate: StudentAttendance[] = [];
        let updated = 0;
        for (const e of input.entries) {
          const note = e.status === "present" ? "" : e.note;
          const existing = marks.get(e.studentId);
          if (!existing) {
            toCreate.push({
              id: newId("SAT", now.getTime()), student_id: e.studentId, class_id: cls.class_id, date: session.date,
              status: e.status, note, marked_by: actor.staff_id, updated_at: ts, session_id: session.session_id,
            });
          } else if (existing.status !== e.status || existing.note !== note) {
            await repos.studentAttendance.update(existing.id, { status: e.status, note, marked_by: actor.staff_id, updated_at: ts });
            updated++;
          }
        }
        await repos.studentAttendance.createMany(toCreate);
        const counts = { present: 0, excused_absent: 0, unexcused_absent: 0 };
        for (const e of input.entries) counts[e.status]++;
        if (toCreate.length || updated)
          await auditAdmin(repos, { entity_type: "student_attendance", entity_id: session.session_id, action: "save", old: null, new: { created: toCreate.length, updated, ...counts }, by: actor.user_id });
        return { created: toCreate.length, updated, counts };
      });
    },

    // ---- Enrollments ----
    /** Who is in a class: through students.class_id for a kindergarten class, through enrollments for a course class. */
    async roster(actor: Actor, classId: string): Promise<{ student: Student; enrollment: Enrollment | null }[]> {
      await settings();
      const cls = await getClass(classId);
      await assertCanSeeClass(actor, cls);
      const students = await repos.students.list();
      const byName = (a: { student: Student }, b: { student: Student }) => a.student.full_name.localeCompare(b.student.full_name, "vi");
      if (!isCourseClass(cls))
        return students.filter((s) => s.class_id === classId && s.status !== "inactive").map((student) => ({ student, enrollment: null })).sort(byName);
      const byId = new Map(students.map((s) => [s.student_id, s]));
      return (await openEnrollments(classId))
        .flatMap((enrollment) => {
          const student = byId.get(enrollment.student_id);
          return student ? [{ student, enrollment }] : [];
        })
        .sort(byName);
    },
    async enroll(actor: Actor, raw: unknown) {
      assertCan(actor, "courses:manage");
      const input = parse(enrollmentSchema, raw);
      const now = await today();
      const cls = await getCourseClass(input.class_id);
      if (cls.status !== "active") throw new ValidationError("Lớp đã ngừng hoạt động.");
      const student = await repos.students.findById(input.student_id);
      if (!student) throw new NotFoundError("Học sinh");
      if (student.status === "inactive") throw new ValidationError("Học sinh đã nghỉ học.");
      return withLock(`enroll:${input.class_id}`, async () => {
        const open = await openEnrollments(input.class_id);
        if (open.some((e) => e.student_id === input.student_id)) throw new ConflictError("Học sinh đã có trong lớp này.");
        if (cls.capacity != null && open.filter((e) => e.status === "active").length >= cls.capacity) throw new ConflictError("Lớp đã đủ sĩ số.");
        const ts = new Date().toISOString();
        const e: Enrollment = {
          enrollment_id: newId(ID_PREFIX.enrollment), student_id: input.student_id, class_id: input.class_id,
          start_date: input.start_date || now, end_date: "", status: "active", price_override: input.price_override,
          created_at: ts, updated_at: ts,
        };
        await repos.enrollments.create(e);
        await auditAdmin(repos, { entity_type: "enrollment", entity_id: e.enrollment_id, action: "create", old: null, new: { student_id: e.student_id, class_id: e.class_id, start_date: e.start_date }, by: actor.user_id });
        return e;
      });
    },
    /** Pause, finish, drop or bring back an enrollment. Finishing or dropping sets the end date (today unless given). */
    async setEnrollmentStatus(actor: Actor, enrollmentId: string, rawStatus: unknown, endDate = "") {
      assertCan(actor, "courses:manage");
      const status = parse(enrollmentStatusSchema, rawStatus);
      const now = await today();
      const current = await repos.enrollments.findById(enrollmentId);
      if (!current) throw new NotFoundError("Ghi danh");
      if (current.status === status) return current;
      return withLock(`enroll:${current.class_id}`, async () => {
        if (OPEN_ENROLLMENT.includes(status) && !OPEN_ENROLLMENT.includes(current.status)) {
          const open = await openEnrollments(current.class_id);
          if (open.some((e) => e.student_id === current.student_id)) throw new ConflictError("Học sinh đã có trong lớp này.");
        }
        if (status === "active") {
          const cls = await getClass(current.class_id);
          const active = (await openEnrollments(current.class_id)).filter((e) => e.status === "active" && e.enrollment_id !== enrollmentId);
          if (cls.capacity != null && active.length >= cls.capacity) throw new ConflictError("Lớp đã đủ sĩ số.");
        }
        const end = status === "finished" || status === "dropped" ? (parse(enrollmentSchema.shape.start_date, endDate) || now) : "";
        const updated = await repos.enrollments.update(enrollmentId, { status, end_date: end, updated_at: new Date().toISOString() });
        await auditAdmin(repos, { entity_type: "enrollment", entity_id: enrollmentId, action: "status", old: { status: current.status, end_date: current.end_date }, new: { status, end_date: end }, by: actor.user_id });
        return updated;
      });
    },
  };
}
