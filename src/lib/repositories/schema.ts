/**
 * Table schemas shared by every storage backend.
 * Column order here = column order in the Google Sheet (header row).
 * Changing order is safe (the Sheets driver maps by header name); renaming a column is a migration.
 */
import { COURSE_COLUMNS_ON_EXISTING_TABLES as COURSE_COLS, COURSE_TABLES } from "./course-schema";

export type ColumnType = "string" | "number" | "nullable_number" | "boolean";

export interface TableSchema {
  name: string; // Google Sheets tab name
  idColumn: string;
  columns: Record<string, ColumnType>;
  appendOnly?: boolean;
  /**
   * Values used for a string column that is empty or missing: when a row is read (rows written before
   * the column existed, e.g. on Google Sheets) and when a row is written without it. Needed where the
   * database only allows certain values, like classes.kind.
   */
  defaults?: Record<string, string>;
}

const s = "string" as const;
const n = "number" as const;
const nn = "nullable_number" as const;
const b = "boolean" as const;

export const TABLES = {
  users: {
    name: "Users",
    idColumn: "user_id",
    columns: {
      user_id: s, auth_user_id: s, email: s, username: s, role: s, staff_id: s,
      account_status: s, must_change_password: b, created_at: s, updated_at: s, last_login_at: s,
    },
  },
  staff: {
    name: "Staff",
    idColumn: "staff_id",
    columns: {
      staff_id: s, full_name: s, email: s, username: s, phone: s, job_title: s, role: s,
      employment_status: s, hourly_rate: n, start_date: s, profile_picture_url: s,
      created_at: s, updated_at: s,
      ...COURSE_COLS.staff,
    },
    defaults: { pay_type: "hourly" },
  },
  attendance: {
    name: "Attendance",
    idColumn: "attendance_id",
    columns: {
      attendance_id: s, staff_id: s, attendance_date: s,
      clock_in_timestamp: s, clock_in_latitude: nn, clock_in_longitude: nn, clock_in_accuracy: nn,
      clock_in_distance: nn, clock_in_status: s,
      clock_out_timestamp: s, clock_out_latitude: nn, clock_out_longitude: nn, clock_out_accuracy: nn,
      clock_out_distance: nn, clock_out_status: s,
      total_working_minutes: nn, approval_status: s, source: s, client_request_id: s,
      clock_out_request_id: s, notes: s,
      created_at: s, updated_at: s,
    },
  },
  attendanceAudit: {
    name: "Attendance_Audit_Log",
    idColumn: "audit_id",
    appendOnly: true,
    columns: {
      audit_id: s, attendance_id: s, action: s, old_value: s, new_value: s, changed_by: s,
      reason: s, timestamp: s,
    },
  },
  adminAudit: {
    name: "Admin_Audit_Log",
    idColumn: "audit_id",
    appendOnly: true,
    columns: {
      audit_id: s, entity_type: s, entity_id: s, action: s, old_value: s, new_value: s,
      changed_by: s, reason: s, timestamp: s,
    },
  },
  students: {
    name: "Students",
    idColumn: "student_id",
    columns: {
      student_id: s, full_name: s, date_of_birth: s, gender: s, class_id: s, parent_name: s,
      parent_phone: s, parent_email: s, emergency_contact_name: s, emergency_contact_phone: s,
      enrollment_date: s, custom_tuition_fee: nn, status: s, created_at: s, updated_at: s,
    },
  },
  classes: {
    name: "Classes",
    idColumn: "class_id",
    columns: {
      class_id: s, class_name: s, age_group: s, assigned_teacher: s, status: s,
      default_tuition_fee: n, default_meal_fee_per_day: n,
      ...COURSE_COLS.classes,
    },
    defaults: { kind: "homeroom" },
  },
  studentAttendance: {
    name: "Student_Attendance",
    idColumn: "id",
    columns: { id: s, student_id: s, class_id: s, date: s, status: s, note: s, marked_by: s, updated_at: s, ...COURSE_COLS.studentAttendance },
  },
  invoices: {
    name: "Invoices",
    idColumn: "id",
    columns: {
      id: s, student_id: s, class_id: s, billing_month: s, tuition_fee: n, meal_days_standard: n,
      meal_fee_per_day: n, meal_fee_total: n, prev_month_excused_days: n, meal_deduction_amount: n,
      other_fee: n, other_fee_note: s, total_amount: n, status: s, paid_at: s, created_at: s, updated_at: s,
    },
  },
  settings: {
    name: "School_Settings",
    idColumn: "setting_id",
    columns: { setting_id: s, setting_name: s, setting_value: s },
  },
  payroll: {
    name: "Payroll_Summary",
    idColumn: "payroll_id",
    columns: {
      payroll_id: s, staff_id: s, period_start: s, period_end: s, approved_minutes: n,
      pending_records: n, hourly_rate: n, estimated_salary: n, approval_status: s,
      generated_by: s, generated_at: s,
      ...COURSE_COLS.payroll,
    },
  },
  // Courses and timetable (docs/COURSES.md). Used only by schools with courses switched on.
  ...COURSE_TABLES,
} satisfies Record<string, TableSchema>;

export type TableKey = keyof typeof TABLES;

/**
 * The list of schools (public.schools). Kept out of TABLES on purpose: it is not per-school data,
 * it has no Google Sheets tab, and only the directory (sign-in and the owner console) reads or writes it.
 */
export const SCHOOLS_TABLE: TableSchema = {
  name: "Schools",
  idColumn: "school_id",
  columns: { school_id: s, name: s, code: s, status: s, created_at: s, updated_at: s },
};

export type Cell = string | number | boolean | null;
export type RawRow = Record<string, Cell>;

/** Converts a raw stored row (strings/numbers from Sheets) into a typed entity. */
export function decodeRow<T>(schema: TableSchema, raw: RawRow): T {
  const out: Record<string, unknown> = {};
  for (const [col, type] of Object.entries(schema.columns)) {
    const v = raw[col];
    switch (type) {
      case "string":
        out[col] = v == null || v === "" ? (schema.defaults?.[col] ?? "") : String(v);
        break;
      case "number": {
        const num = typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, ""));
        out[col] = Number.isFinite(num) ? num : 0;
        break;
      }
      case "nullable_number": {
        if (v === "" || v == null) out[col] = null;
        else {
          const num = typeof v === "number" ? v : Number(v);
          out[col] = Number.isFinite(num) ? num : null;
        }
        break;
      }
      case "boolean":
        out[col] = v === true || String(v).toUpperCase() === "TRUE";
        break;
    }
  }
  return out as T;
}

/** Converts an entity to storable cells. Unknown keys are dropped. */
export function encodeRow(schema: TableSchema, entity: Record<string, unknown>): RawRow {
  const out: RawRow = {};
  for (const [col, type] of Object.entries(schema.columns)) {
    const v = entity[col];
    if (type === "boolean") out[col] = v === true;
    else if (type === "number") out[col] = typeof v === "number" && Number.isFinite(v) ? v : 0;
    else if (type === "nullable_number")
      out[col] = typeof v === "number" && Number.isFinite(v) ? v : "";
    else out[col] = v == null || v === "" ? (schema.defaults?.[col] ?? "") : String(v);
  }
  return out;
}
