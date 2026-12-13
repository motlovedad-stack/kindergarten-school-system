import { z } from "zod";
import { PAYMENT_METHODS, ROLES, STUDENT_ATTENDANCE_STATUSES, STUDENT_STATUSES } from "../domain/types";
import { COURSE_STATUSES, ENROLLMENT_STATUSES, FEE_PLANS, PAY_TYPES } from "../domain/courses";
import { COUNTRIES, DEFAULT_COUNTRY, DEFAULT_CURRENCY, DEFAULT_TIME_ZONE, MAX_QR_IMAGE_CHARS, isKnownCurrency, isValidTimeZone } from "../domain/locale";
import { ValidationError } from "../errors";
import { PASSWORD_MIN_LENGTH } from "../auth/types";

const trimmed = (max = 200) => z.string().trim().max(max);
const optionalText = (max = 200) => trimmed(max).optional().default("");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ (YYYY-MM-DD)");
const optionalDate = z.union([date, z.literal("")]).optional().default("");
const phone = z.union([z.string().trim().regex(/^[+0-9 ().-]{6,20}$/, "Số điện thoại không hợp lệ"), z.literal("")]).optional().default("");
const email = z.string().trim().toLowerCase().email("E-mail không hợp lệ").max(200);
const optionalEmail = z.union([email, z.literal("")]).optional().default("");

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "Tên đăng nhập: 3–32 ký tự, gồm chữ không dấu, số, dấu chấm, gạch ngang hoặc gạch dưới");

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự`)
  .max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /[0-9]/.test(p), "Mật khẩu phải có cả chữ và số");

export const staffCreateSchema = z.object({
  full_name: trimmed(120).min(2, "Vui lòng nhập họ tên"),
  email: optionalEmail,
  username: usernameSchema,
  phone,
  job_title: optionalText(80),
  role: z.enum(ROLES),
  hourly_rate: z.coerce.number().int("Whole numbers only").min(0).max(10_000_000),
  start_date: optionalDate,
  profile_picture_url: z.union([z.string().trim().url().startsWith("https://", "Hãy dùng liên kết https://"), z.literal("")]).optional().default(""),
  /** Courses only (docs/COURSES.md): how the person is paid, and their pay per lesson. Left out = kept as it is. */
  pay_type: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(PAY_TYPES).optional()),
  session_rate: z.preprocess(
    (v) => (v === "" || v == null ? undefined : typeof v === "string" ? Number(v.replace(/[.,\s]/g, "")) : v),
    z.number({ error: "Số tiền không hợp lệ" }).int("Chỉ nhập số nguyên").min(0, "Không được âm").max(1_000_000_000).optional(),
  ),
  /** Required unless the e-mail already has a login at another school (then that login is added here). */
  initial_password: z.union([passwordSchema, z.literal("")]).optional().default(""),
});

export const staffUpdateSchema = staffCreateSchema.omit({ initial_password: true });

/** Accepts "3.500.000", "3,500", "3500000" or a number. Whole units of the center's currency. */
const money = z.preprocess(
  (v) => (v === "" || v == null ? 0 : typeof v === "string" ? Number(v.replace(/[.,\s]/g, "")) : v),
  z.number({ error: "Số tiền không hợp lệ" }).int("Chỉ nhập số nguyên").min(0, "Không được âm").max(1_000_000_000),
);

export const studentSchema = z.object({
  full_name: trimmed(120).min(2, "Vui lòng nhập họ tên"),
  date_of_birth: optionalDate,
  gender: z.enum(["male", "female", "other", ""]).optional().default(""),
  class_id: optionalText(40),
  parent_name: optionalText(120),
  parent_phone: phone,
  parent_email: optionalEmail,
  emergency_contact_name: optionalText(120),
  emergency_contact_phone: phone,
  enrollment_date: optionalDate,
  custom_tuition_fee: z.preprocess(
    (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v.replace(/[.,\s]/g, "")) : v),
    z.number({ error: "Học phí phải là số" }).int().min(0).max(1_000_000_000).nullable(),
  ),
  status: z.enum(STUDENT_STATUSES).default("active"),
});

export const classSchema = z.object({
  class_name: trimmed(60).min(1, "Vui lòng nhập tên lớp"),
  age_group: optionalText(40),
  assigned_teacher: optionalText(40),
  status: z.enum(["active", "inactive"]).default("active"),
  default_tuition_fee: money,
  default_meal_fee_per_day: money,
});

const optionalCoord = (limit: number) =>
  z.preprocess(
    (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v) : v),
    z.number({ error: "Phải là số" }).min(-limit).max(limit).nullable(),
  );
const boolish = z.preprocess((v) => v === true || v === "true" || v === "on" || v === "1", z.boolean());

export const settingsSchema = z.object({
  school_name: trimmed(120).min(1),
  school_latitude: optionalCoord(90),
  school_longitude: optionalCoord(180),
  attendance_radius_m: z.coerce.number().int().min(20).max(5000),
  gps_accuracy_threshold_m: z.coerce.number().int().min(5).max(5000),
  max_position_age_s: z.coerce.number().int().min(10).max(3600),
  auto_approve_verified: boolish,
  work_start_time: z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal("")]),
  late_grace_minutes: z.coerce.number().int().min(0).max(120),
  bank_bin: z.union([z.string().trim().regex(/^\d{6}$/, "Mã BIN ngân hàng gồm 6 chữ số"), z.literal("")]).default(""),
  bank_account_no: z.union([z.string().trim().regex(/^[0-9A-Za-z]{4,25}$/, "Số tài khoản không hợp lệ"), z.literal("")]).default(""),
  bank_account_name: z.string().trim().max(60).default(""),
  default_meal_days_per_month: z.coerce.number().int().min(1, "Từ 1 đến 31 ngày").max(31, "Từ 1 đến 31 ngày"),
  // Optional so that older forms and scripts that don't send them keep the Vietnam defaults.
  country: z.string().trim().refine((c) => c in COUNTRIES, "Quốc gia không hợp lệ").optional().default(DEFAULT_COUNTRY),
  time_zone: z.string().trim().refine(isValidTimeZone, "Múi giờ không hợp lệ").optional().default(DEFAULT_TIME_ZONE),
  currency: z.string().trim().toUpperCase().refine(isKnownCurrency, "Loại tiền không hợp lệ").optional().default(DEFAULT_CURRENCY),
  payment_method: z.enum(PAYMENT_METHODS).optional().default("vietqr"),
  payment_qr_image: z
    .union([
      z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/, "Ảnh QR không hợp lệ").max(MAX_QR_IMAGE_CHARS, "Ảnh QR quá lớn. Hãy dùng ảnh nhỏ hơn."),
      z.literal(""),
    ])
    .optional()
    .default(""),
  payment_instructions: z.string().trim().max(500).optional().default(""),
  // Switched on with settingsService.setCoursesEnabled; the settings form leaves it as it is.
  courses_enabled: boolish.optional().default(false),
  // Set with settingsService.setUnexcusedUsesSession; the settings form leaves it as it is.
  unexcused_uses_session: boolish.optional().default(true),
});

export const studentAttendanceSaveSchema = z.object({
  classId: z.string().min(1).max(40),
  date: date,
  entries: z
    .array(
      z.object({
        studentId: z.string().min(1).max(40),
        status: z.enum(STUDENT_ATTENDANCE_STATUSES),
        note: z.string().trim().max(200).optional().default(""),
      }),
    )
    .max(300),
});

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Tháng không hợp lệ (YYYY-MM)");

export const invoiceEditSchema = z.object({
  tuition_fee: money,
  meal_days_standard: z.coerce.number().int().min(0).max(31),
  prev_month_excused_days: z.coerce.number().int().min(0).max(31),
  other_fee: z.preprocess(
    (v) => (v === "" || v == null ? 0 : typeof v === "string" ? Number(v.replace(/[.,\s]/g, "")) : v),
    z.number({ error: "Số tiền không hợp lệ" }).int().min(-1_000_000_000).max(1_000_000_000),
  ),
  other_fee_note: z.string().trim().max(200).optional().default(""),
  reason: z.string().trim().max(500).optional().default(""),
});

export const gpsReadingSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().min(0).max(1_000_000).nullable(),
  positionTimestamp: z.number().int().nullable(),
  error: z.string().max(60).optional(),
});

export const clockSchema = z.object({
  reading: gpsReadingSchema,
  clientRequestId: z.string().uuid(),
});

export const dateRangeSchema = z
  .object({ from: date, to: date })
  .refine((r) => r.from <= r.to, "Ngày bắt đầu phải trước ngày kết thúc");

// ---- Courses and timetable (docs/COURSES.md) ----

const clock = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ không hợp lệ (HH:MM)");
const count = (max: number) => z.coerce.number().int("Chỉ nhập số nguyên").min(0, "Không được âm").max(max);
const optionalMoney = z.preprocess(
  (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v.replace(/[.,\s]/g, "")) : v),
  z.number({ error: "Số tiền không hợp lệ" }).int("Chỉ nhập số nguyên").min(0, "Không được âm").max(1_000_000_000).nullable(),
);
const endsAfterStart = (r: { start_time: string; end_time: string }) => r.end_time > r.start_time;
const datesInOrder = (a: string, b: string) => !a || !b || a <= b;

export const courseSchema = z
  .object({
    name: trimmed(120).min(1, "Vui lòng nhập tên khóa học"),
    subject: optionalText(80),
    level: optionalText(80),
    total_sessions: count(1000).default(0),
    session_minutes: count(600).default(0),
    fee_plan: z.enum(FEE_PLANS).default("monthly"),
    price: money,
    package_sessions: count(1000).default(0),
    status: z.enum(COURSE_STATUSES).default("active"),
  })
  .refine((c) => c.fee_plan !== "package" || c.package_sessions > 0, { message: "Nhập số buổi của một gói", path: ["package_sessions"] });

export const courseClassSchema = z
  .object({
    class_name: trimmed(60).min(1, "Vui lòng nhập tên lớp"),
    course_id: z.string().trim().min(1, "Chọn khóa học").max(40),
    assigned_teacher: optionalText(40),
    status: z.enum(["active", "inactive"]).default("active"),
    start_date: optionalDate,
    end_date: optionalDate,
    room: optionalText(40),
    capacity: z.preprocess(
      (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v) : v),
      z.number({ error: "Sĩ số phải là số" }).int().min(1).max(1000).nullable(),
    ),
    teacher_session_rate: optionalMoney,
  })
  .refine((c) => datesInOrder(c.start_date, c.end_date), { message: "Ngày bắt đầu phải trước ngày kết thúc", path: ["end_date"] });

export const scheduleSchema = z
  .object({
    weekday: z.coerce.number().int().min(1, "Thứ không hợp lệ").max(7, "Thứ không hợp lệ"),
    start_time: clock,
    end_time: clock,
    room: optionalText(40),
    teacher_id: optionalText(40),
    valid_from: optionalDate,
    valid_to: optionalDate,
  })
  .refine(endsAfterStart, { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["end_time"] })
  .refine((r) => datesInOrder(r.valid_from, r.valid_to), { message: "Ngày bắt đầu phải trước ngày kết thúc", path: ["valid_to"] });

/** A lesson added by hand: a make-up or extra lesson. */
export const sessionAddSchema = z
  .object({
    date: date,
    start_time: clock,
    end_time: clock,
    room: optionalText(40),
    teacher_id: optionalText(40),
    note: optionalText(200),
  })
  .refine(endsAfterStart, { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["end_time"] });

export const enrollmentSchema = z.object({
  student_id: z.string().trim().min(1, "Chọn học sinh").max(40),
  class_id: z.string().trim().min(1, "Chọn lớp").max(40),
  start_date: optionalDate,
  price_override: optionalMoney,
});

export const enrollmentStatusSchema = z.enum(ENROLLMENT_STATUSES);

/** Attendance for one lesson of a course class. */
export const lessonAttendanceSaveSchema = z.object({
  sessionId: z.string().min(1).max(40),
  entries: studentAttendanceSaveSchema.shape.entries,
});

/** Parses or throws a ValidationError with a readable message and per-field errors. */
/** Owner console: a new school and its first principal. */
export const schoolCreateSchema = z.object({
  name: trimmed(100).min(2, "Vui lòng nhập tên trường"),
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,39}$/, "Mã trường: 2–40 ký tự, gồm chữ không dấu, số hoặc gạch ngang"),
  principal_name: trimmed(120).min(2, "Vui lòng nhập họ tên"),
  principal_email: email,
  principal_username: usernameSchema,
  /** Only needed when the e-mail has no login yet. */
  initial_password: z.union([passwordSchema, z.literal("")]).optional().default(""),
});

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const issue of res.error.issues) {
    const key = issue.path.join(".") || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  throw new ValidationError(Object.values(fields)[0] ?? "Dữ liệu không hợp lệ", fields);
}
