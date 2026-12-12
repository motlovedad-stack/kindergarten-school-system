/**
 * Courses and timetable (docs/COURSES.md): what a centre sells, the class groups that take it,
 * their weekly timetable, each lesson on a date, and who is enrolled in which class.
 */

/** homeroom: a kindergarten class, students are in it through students.class_id. course: a group taking a course, students are in it through enrollments. */
export const CLASS_KINDS = ["homeroom", "course"] as const;
export type ClassKind = (typeof CLASS_KINDS)[number];

/** monthly: a fee each month; per_course: one fee for the whole course; package: a fee for package_sessions lessons; per_session: a fee for each lesson attended. */
export const FEE_PLANS = ["monthly", "per_course", "package", "per_session"] as const;
export type FeePlan = (typeof FEE_PLANS)[number];

export const COURSE_STATUSES = ["active", "archived"] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];

export const SESSION_STATUSES = ["scheduled", "held", "cancelled", "makeup"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const ENROLLMENT_STATUSES = ["active", "paused", "finished", "dropped"] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const PAY_TYPES = ["hourly", "per_session", "both"] as const;
export type PayType = (typeof PAY_TYPES)[number];

export interface Course {
  course_id: string;
  name: string;
  subject: string;
  level: string;
  total_sessions: number; // 0 = open-ended
  session_minutes: number;
  fee_plan: FeePlan;
  price: number; // in the center's currency; what it covers depends on fee_plan
  package_sessions: number; // lessons in one package (fee_plan "package")
  status: CourseStatus;
  created_at: string;
  updated_at: string;
}

/** A weekly slot of a class: "Mondays 18:00-19:30 in room 2 with teacher X". */
export interface ClassSchedule {
  schedule_id: string;
  class_id: string;
  weekday: number; // 1 = Monday ... 7 = Sunday
  start_time: string; // "HH:MM", the center's local time
  end_time: string;
  room: string;
  teacher_id: string; // staff_id, "" = the class's teacher
  valid_from: string; // YYYY-MM-DD or "" (from the class start)
  valid_to: string; // YYYY-MM-DD or "" (until the class end)
  created_at: string;
  updated_at: string;
}

/** One lesson on one date. schedule_id "" = added by hand (a make-up or extra lesson). */
export interface ClassSession {
  session_id: string;
  class_id: string;
  schedule_id: string;
  date: string; // YYYY-MM-DD, the center's local date
  start_time: string;
  end_time: string;
  room: string;
  teacher_id: string;
  status: SessionStatus;
  note: string;
  held_at: string; // ISO UTC, when it was marked held
  created_at: string;
  updated_at: string;
}

/** A student in a course class. Kindergarten (homeroom) classes keep using students.class_id. */
export interface Enrollment {
  enrollment_id: string;
  student_id: string;
  class_id: string;
  start_date: string;
  end_date: string;
  status: EnrollmentStatus;
  /** null = the course price */
  price_override: number | null;
  created_at: string;
  updated_at: string;
}

/** A line of an invoice for course fees (used from step 4). */
export interface InvoiceLine {
  line_id: string;
  invoice_id: string;
  enrollment_id: string;
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
  sessions: number;
  created_at: string;
}
