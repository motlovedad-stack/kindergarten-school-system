import type { TableSchema } from "./schema";

/**
 * Courses and timetable: the tables and columns added by
 * supabase/migrations/20261212000000_courses.sql (see docs/COURSES.md).
 *
 * Kept out of TABLES on purpose, for now. The Supabase driver writes every column listed in TABLES,
 * so listing a column there before the live database has it would make saves fail. The next step
 * moves these into TABLES once the migration has been applied to the live database.
 */

const s = "string" as const;
const n = "number" as const;
const nn = "nullable_number" as const;

export const CLASS_KINDS = ["homeroom", "course"] as const;
export type ClassKind = (typeof CLASS_KINDS)[number];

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

export const COURSE_TABLES = {
  courses: {
    name: "Courses",
    idColumn: "course_id",
    columns: {
      course_id: s, name: s, subject: s, level: s, total_sessions: n, session_minutes: n,
      fee_plan: s, price: n, package_sessions: n, status: s, created_at: s, updated_at: s,
    },
  },
  classSchedules: {
    name: "Class_Schedules",
    idColumn: "schedule_id",
    columns: {
      schedule_id: s, class_id: s, weekday: n, start_time: s, end_time: s, room: s, teacher_id: s,
      valid_from: s, valid_to: s, created_at: s, updated_at: s,
    },
  },
  classSessions: {
    name: "Class_Sessions",
    idColumn: "session_id",
    columns: {
      session_id: s, class_id: s, schedule_id: s, date: s, start_time: s, end_time: s, room: s,
      teacher_id: s, status: s, note: s, held_at: s, created_at: s, updated_at: s,
    },
  },
  enrollments: {
    name: "Enrollments",
    idColumn: "enrollment_id",
    columns: {
      enrollment_id: s, student_id: s, class_id: s, start_date: s, end_date: s, status: s,
      price_override: nn, created_at: s, updated_at: s,
    },
  },
  invoiceLines: {
    name: "Invoice_Lines",
    idColumn: "line_id",
    columns: {
      line_id: s, invoice_id: s, enrollment_id: s, description: s, quantity: n, unit_price: n,
      amount: n, sessions: n, created_at: s,
    },
  },
} satisfies Record<string, TableSchema>;

/** Columns the migration adds to existing tables (keyed by the TABLES key they will join). */
export const COURSE_COLUMNS_ON_EXISTING_TABLES = {
  classes: {
    kind: s, course_id: s, start_date: s, end_date: s, room: s, capacity: nn, teacher_session_rate: nn,
  },
  studentAttendance: { session_id: s },
  staff: { pay_type: s, session_rate: n },
  payroll: { sessions_count: n, session_pay: n },
} satisfies Record<string, TableSchema["columns"]>;
