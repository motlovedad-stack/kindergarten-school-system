import type { ClassKind, PayType } from "./courses";

export const ROLES = ["principal", "admin", "teacher"] as const;
export type Role = (typeof ROLES)[number];

export const GPS_STATUSES = [
  "verified",
  "outside_radius",
  "low_accuracy",
  "stale_position",
  "location_unavailable",
] as const;
export type GpsStatus = (typeof GPS_STATUSES)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "void"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export type AccountStatus = "active" | "disabled";
export type EmploymentStatus = "active" | "inactive";

export interface User {
  user_id: string;
  auth_user_id: string;
  email: string;
  username: string;
  role: Role;
  staff_id: string;
  account_status: AccountStatus;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string;
}

export interface Staff {
  staff_id: string;
  full_name: string;
  email: string;
  username: string;
  phone: string;
  job_title: string;
  role: Role;
  employment_status: EmploymentStatus;
  hourly_rate: number;
  start_date: string;
  profile_picture_url: string;
  created_at: string;
  updated_at: string;
  /** How this person is paid. Missing = "hourly", as everyone was before courses. */
  pay_type?: PayType;
  /** Pay for one lesson taught (pay_type "per_session" or "both"). */
  session_rate?: number;
}

export interface Attendance {
  attendance_id: string;
  staff_id: string;
  attendance_date: string; // YYYY-MM-DD, the center's local date
  clock_in_timestamp: string; // ISO UTC
  clock_in_latitude: number | null;
  clock_in_longitude: number | null;
  clock_in_accuracy: number | null;
  clock_in_distance: number | null;
  clock_in_status: GpsStatus | "";
  clock_out_timestamp: string; // "" while open
  clock_out_latitude: number | null;
  clock_out_longitude: number | null;
  clock_out_accuracy: number | null;
  clock_out_distance: number | null;
  clock_out_status: GpsStatus | "";
  total_working_minutes: number | null;
  approval_status: ApprovalStatus;
  source: "self" | "manual";
  client_request_id: string;
  clock_out_request_id: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export const ATTENDANCE_ACTIONS = [
  "clock_in",
  "clock_out",
  "correct",
  "create_manual",
  "approve",
  "reject",
  "void_duplicate",
] as const;
export type AttendanceAction = (typeof ATTENDANCE_ACTIONS)[number];

export interface AttendanceAudit {
  audit_id: string;
  attendance_id: string;
  action: AttendanceAction;
  old_value: string; // JSON
  new_value: string; // JSON
  changed_by: string; // user_id or "system"
  reason: string;
  timestamp: string;
}

export interface AdminAudit {
  audit_id: string;
  entity_type:
    | "user" | "staff" | "student" | "class" | "settings" | "payroll" | "student_attendance" | "invoice" | "school"
    | "course" | "class_schedule" | "class_session" | "enrollment";
  entity_id: string;
  action: string;
  old_value: string;
  new_value: string;
  changed_by: string;
  reason: string;
  timestamp: string;
}

export interface Student {
  student_id: string;
  full_name: string;
  date_of_birth: string;
  gender: "male" | "female" | "other" | "";
  class_id: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  enrollment_date: string;
  /** null = use the class default */
  custom_tuition_fee: number | null;
  status: StudentStatus;
  created_at: string;
  updated_at: string;
}

export const STUDENT_STATUSES = ["active", "paused", "inactive"] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

export interface SchoolClass {
  class_id: string;
  class_name: string;
  age_group: string;
  assigned_teacher: string; // staff_id
  status: "active" | "inactive";
  default_tuition_fee: number; // per month, in the center's currency
  default_meal_fee_per_day: number; // per day, in the center's currency
  // Courses (docs/COURSES.md). Missing = a kindergarten class, as every class was before courses.
  kind?: ClassKind;
  course_id?: string;
  start_date?: string; // YYYY-MM-DD or ""
  end_date?: string;
  room?: string;
  capacity?: number | null; // null = no limit
  /** Pay per lesson for this class's teacher; null = the teacher's own session_rate. */
  teacher_session_rate?: number | null;
}

export const STUDENT_ATTENDANCE_STATUSES = ["present", "excused_absent", "unexcused_absent"] as const;
export type StudentAttendanceStatus = (typeof STUDENT_ATTENDANCE_STATUSES)[number];

/** One row per (student_id, date). */
export interface StudentAttendance {
  id: string;
  student_id: string;
  class_id: string;
  date: string; // YYYY-MM-DD, the center's local date
  status: StudentAttendanceStatus;
  note: string;
  marked_by: string; // staff_id
  updated_at: string;
  /** The lesson this mark is for; "" or missing = the whole day, as kindergarten attendance is. */
  session_id?: string;
}

/** Monthly tuition invoice. One row per (student_id, billing_month). */
export interface Invoice {
  id: string;
  student_id: string;
  class_id: string;
  billing_month: string; // YYYY-MM
  tuition_fee: number;
  meal_days_standard: number;
  meal_fee_per_day: number;
  meal_fee_total: number;
  prev_month_excused_days: number;
  meal_deduction_amount: number;
  other_fee: number;
  other_fee_note: string;
  total_amount: number;
  /** "void" marks an accidental duplicate created by a race; it is hidden and never billed. */
  status: "unpaid" | "paid" | "void";
  paid_at: string;
  created_at: string;
  updated_at: string;
}

export interface PayrollSummary {
  payroll_id: string;
  staff_id: string;
  period_start: string;
  period_end: string;
  approved_minutes: number;
  pending_records: number;
  hourly_rate: number;
  estimated_salary: number;
  approval_status: "draft" | "final";
  generated_by: string;
  generated_at: string;
  /** Lessons taught and their pay (per-lesson pay, from step 4). Missing = 0. */
  sessions_count?: number;
  session_pay?: number;
}

export interface SchoolSettings {
  school_name: string;
  school_latitude: number | null;
  school_longitude: number | null;
  attendance_radius_m: number;
  gps_accuracy_threshold_m: number;
  max_position_age_s: number;
  auto_approve_verified: boolean;
  work_start_time: string; // "HH:MM" or "" (late tracking disabled)
  late_grace_minutes: number;
  bank_bin: string; // VietQR bank BIN, e.g. 970436 (Vietcombank)
  bank_account_no: string;
  bank_account_name: string;
  default_meal_days_per_month: number;
  /** ISO country code, e.g. "VN", "PH". Picks the defaults below in the settings screen. */
  country: string;
  /** IANA time zone used for every date and time at this center, e.g. "Asia/Manila". */
  time_zone: string;
  /** ISO currency code for fees and pay, e.g. "VND", "PHP". */
  currency: string;
  /** "vietqr": a VietQR code per invoice (Vietnamese banks). "own_qr": the center's own QR picture (GCash, QR Ph, DuitNow, KHQR…). */
  payment_method: PaymentMethod;
  /** The center's own payment QR as a small data:image URL, or "". */
  payment_qr_image: string;
  /** How parents should pay, shown under the QR and in the parent message (bank, account, e-wallet number). */
  payment_instructions: string;
  /** Courses, timetable and enrollments (docs/COURSES.md). Off until the centre switches it on. */
  courses_enabled: boolean;
  /** Courses: does an unexcused absence use up a lesson of a package or a per-lesson fee? Present always does, excused never. */
  unexcused_uses_session: boolean;
}

export const PAYMENT_METHODS = ["vietqr", "own_qr"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DEFAULT_SETTINGS: SchoolSettings = {
  school_name: "English Kindergarten",
  school_latitude: null,
  school_longitude: null,
  attendance_radius_m: 200,
  gps_accuracy_threshold_m: 100,
  max_position_age_s: 120,
  auto_approve_verified: true,
  work_start_time: "",
  late_grace_minutes: 5,
  bank_bin: "",
  bank_account_no: "",
  bank_account_name: "",
  default_meal_days_per_month: 22,
  country: "VN",
  time_zone: "Asia/Ho_Chi_Minh",
  currency: "VND",
  payment_method: "vietqr",
  payment_qr_image: "",
  payment_instructions: "",
  courses_enabled: false,
  unexcused_uses_session: true,
};

/** One GPS reading as reported by the browser. All fields optional: permission may be denied. */
export interface GpsReading {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  /** epoch ms of the position fix, as reported by the browser */
  positionTimestamp: number | null;
  /** why location is missing, e.g. "permission_denied" */
  error?: string;
}

/** The authenticated actor performing an operation. */
export interface Actor {
  /** The school this session is working in. All data access is limited to it. */
  school_id: string;
  user_id: string;
  staff_id: string;
  role: Role;
  email: string;
  username: string;
  full_name: string;
  /** Display name of the current school (from the schools list). */
  school_name?: string;
}

export type SchoolStatus = "active" | "paused" | "closed";

/** A school on this deployment (public.schools). Only active schools can be signed in to. */
export interface School {
  school_id: string;
  name: string;
  code: string;
  status: SchoolStatus;
  created_at: string;
  updated_at: string;
}
