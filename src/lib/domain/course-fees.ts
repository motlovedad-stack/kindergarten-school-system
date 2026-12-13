import type { Invoice, SchoolClass, StudentAttendance, StudentAttendanceStatus } from "./types";
import type { ClassSession, Course, Enrollment, InvoiceLine } from "./courses";
import { addDays } from "./time";
import { prevMonth } from "./billing";

/**
 * Course fees (docs/COURSES.md, step 4). One monthly invoice per student, with a line for each course class:
 * - monthly: the class's monthly fee, added by the monthly run;
 * - per_session: the lessons the student used last month × the price per lesson, added by the monthly run;
 * - per_course: billed once, from the student's row in the class;
 * - package: a package of lessons, sold from the student's row in the class; each sale adds a line with its lessons.
 * A free make-up lesson is a line with amount 0 and one lesson.
 */

/** A package student with this many lessons left (or fewer) shows on the "running low" list. */
export const LOW_PACKAGE_LESSONS = 2;

/** The parts of a line the fee rules decide; the service adds the ids, the invoice and the time. */
export type LineDraft = Pick<InvoiceLine, "enrollment_id" | "description" | "quantity" | "unit_price" | "amount" | "sessions">;

/** "2026-12" -> "2026-12-31" */
export function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return addDays(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), -1);
}

export function enrollmentPrice(e: Pick<Enrollment, "price_override">, course: Pick<Course, "price">): number {
  return e.price_override ?? course.price;
}

/** Does this mark use up one of the student's lessons? Present always does, excused never, unexcused as the center chose. */
export function usesLesson(status: StudentAttendanceStatus, unexcusedUsesLesson: boolean): boolean {
  if (status === "present") return true;
  if (status === "unexcused_absent") return unexcusedUsesLesson;
  return false;
}

/** Lesson marks only (rows with a session), the latest per (student, lesson). */
export function latestLessonMarks(rows: StudentAttendance[]): StudentAttendance[] {
  const map = new Map<string, StudentAttendance>();
  for (const r of rows) {
    if (!r.session_id) continue;
    const k = `${r.student_id}|${r.session_id}`;
    const cur = map.get(k);
    if (!cur || r.updated_at > cur.updated_at) map.set(k, r);
  }
  return [...map.values()];
}

/** The lessons of one class a student used, between two dates (inclusive). Cancelled lessons never count. */
export function lessonsUsed(args: {
  studentId: string;
  classId: string;
  from: string;
  to: string;
  marks: StudentAttendance[]; // from latestLessonMarks
  sessions: Map<string, ClassSession>;
  unexcusedUsesLesson: boolean;
}): number {
  let n = 0;
  for (const m of args.marks) {
    if (m.student_id !== args.studentId || !m.session_id) continue;
    const s = args.sessions.get(m.session_id);
    if (!s || s.class_id !== args.classId || s.status === "cancelled") continue;
    if ((args.from && s.date < args.from) || (args.to && s.date > args.to)) continue;
    if (usesLesson(m.status, args.unexcusedUsesLesson)) n++;
  }
  return n;
}

/** Is a monthly fee due for this enrollment in this month? Only active enrollments that have started by the month's end. */
export function monthlyFeeDue(e: Enrollment, month: string): boolean {
  if (e.status !== "active") return false;
  if (e.start_date && e.start_date > monthEnd(month)) return false;
  if (e.end_date && e.end_date < `${month}-01`) return false;
  return true;
}

/**
 * The lines the monthly run adds to a student's invoice for `month`:
 * a monthly fee for each active monthly class, and last month's used lessons for each per-lesson class.
 */
export function monthlyRunLines(args: {
  month: string;
  studentId: string;
  enrollments: Enrollment[];
  classes: Map<string, SchoolClass>;
  courses: Map<string, Course>;
  sessions: Map<string, ClassSession>;
  marks: StudentAttendance[];
  unexcusedUsesLesson: boolean;
}): LineDraft[] {
  const out: LineDraft[] = [];
  const last = prevMonth(args.month);
  // The latest enrollment of the student in each class (a student may leave and come back).
  const byClass = new Map<string, Enrollment>();
  for (const e of args.enrollments) {
    if (e.student_id !== args.studentId) continue;
    const cur = byClass.get(e.class_id);
    if (!cur || e.created_at > cur.created_at) byClass.set(e.class_id, e);
  }
  for (const e of byClass.values()) {
    const cls = args.classes.get(e.class_id);
    const course = cls ? args.courses.get(cls.course_id ?? "") : undefined;
    if (!cls || !course) continue;
    const price = enrollmentPrice(e, course);
    const description = cls.class_name || course.name;
    if (course.fee_plan === "monthly" && monthlyFeeDue(e, args.month)) {
      out.push({ enrollment_id: e.enrollment_id, description, quantity: 1, unit_price: price, amount: price, sessions: 0 });
    } else if (course.fee_plan === "per_session") {
      const used = lessonsUsed({
        studentId: args.studentId, classId: e.class_id, from: `${last}-01`, to: monthEnd(last),
        marks: args.marks, sessions: args.sessions, unexcusedUsesLesson: args.unexcusedUsesLesson,
      });
      if (used > 0) out.push({ enrollment_id: e.enrollment_id, description, quantity: used, unit_price: price, amount: used * price, sessions: 0 });
    }
  }
  return out.sort((a, b) => a.description.localeCompare(b.description, "vi"));
}

/** The line for a per-course fee, a package sale or a free make-up lesson. */
export function chargeLine(kind: "fee" | "free", e: Enrollment, cls: SchoolClass, course: Course): LineDraft {
  const description = cls.class_name || course.name;
  if (kind === "free") return { enrollment_id: e.enrollment_id, description, quantity: 1, unit_price: 0, amount: 0, sessions: 1 };
  const price = enrollmentPrice(e, course);
  return {
    enrollment_id: e.enrollment_id, description, quantity: 1, unit_price: price, amount: price,
    sessions: course.fee_plan === "package" ? course.package_sessions : 0,
  };
}

export function linesTotal(lines: Pick<InvoiceLine, "amount">[]): number {
  return lines.reduce((s, l) => s + l.amount, 0);
}

/** Lines that still count: those on invoices that were not voided. */
export function liveLines(lines: InvoiceLine[], invoices: Invoice[]): InvoiceLine[] {
  const live = new Set(invoices.filter((i) => i.status !== "void").map((i) => i.id));
  return lines.filter((l) => live.has(l.invoice_id));
}

export interface PackageBalance {
  bought: number;
  used: number;
  left: number;
}

/** Lessons bought (package and free lines) minus lessons used since the enrollment started. */
export function packageBalance(args: {
  enrollment: Enrollment;
  lines: InvoiceLine[]; // live lines
  marks: StudentAttendance[];
  sessions: Map<string, ClassSession>;
  unexcusedUsesLesson: boolean;
}): PackageBalance {
  const e = args.enrollment;
  const bought = args.lines.filter((l) => l.enrollment_id === e.enrollment_id).reduce((s, l) => s + l.sessions, 0);
  const used = lessonsUsed({
    studentId: e.student_id, classId: e.class_id, from: e.start_date, to: e.end_date,
    marks: args.marks, sessions: args.sessions, unexcusedUsesLesson: args.unexcusedUsesLesson,
  });
  return { bought, used, left: bought - used };
}
