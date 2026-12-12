import type { TableSchema } from "./schema";

/**
 * Courses and timetable: the tables and columns added by
 * supabase/migrations/20261212000000_courses.sql (see docs/COURSES.md).
 *
 * schema.ts adds these to TABLES. The Supabase driver writes every column listed there, so the
 * migration must be applied to a database before this code runs against it.
 * tests/course-schema.test.ts checks that this list and the migration match.
 */

const s = "string" as const;
const n = "number" as const;
const nn = "nullable_number" as const;

export {
  CLASS_KINDS, FEE_PLANS, COURSE_STATUSES, SESSION_STATUSES, ENROLLMENT_STATUSES, PAY_TYPES,
  type ClassKind, type FeePlan, type CourseStatus, type SessionStatus, type EnrollmentStatus, type PayType,
} from "../domain/courses";

export const COURSE_TABLES = {
  courses: {
    name: "Courses",
    idColumn: "course_id",
    columns: {
      course_id: s, name: s, subject: s, level: s, total_sessions: n, session_minutes: n,
      fee_plan: s, price: n, package_sessions: n, status: s, created_at: s, updated_at: s,
    },
    defaults: { fee_plan: "monthly", status: "active" },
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
    defaults: { status: "scheduled" },
  },
  enrollments: {
    name: "Enrollments",
    idColumn: "enrollment_id",
    columns: {
      enrollment_id: s, student_id: s, class_id: s, start_date: s, end_date: s, status: s,
      price_override: nn, created_at: s, updated_at: s,
    },
    defaults: { status: "active" },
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
