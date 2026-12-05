import { z } from "zod";
import { ROLES } from "../domain/types";
import { ValidationError } from "../errors";
import { PASSWORD_MIN_LENGTH } from "../auth/types";

const trimmed = (max = 200) => z.string().trim().max(max);
const optionalText = (max = 200) => trimmed(max).optional().default("");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const optionalDate = z.union([date, z.literal("")]).optional().default("");
const phone = z.union([z.string().trim().regex(/^[+0-9 ().-]{6,20}$/, "Invalid phone number"), z.literal("")]).optional().default("");
const email = z.string().trim().toLowerCase().email("Invalid e-mail").max(200);
const optionalEmail = z.union([email, z.literal("")]).optional().default("");

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "Username: 3–32 characters, letters, numbers, dot, dash or underscore");

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /[0-9]/.test(p), "Password must contain letters and numbers");

export const staffCreateSchema = z.object({
  full_name: trimmed(120).min(2, "Full name is required"),
  email: optionalEmail,
  username: usernameSchema,
  phone,
  job_title: optionalText(80),
  role: z.enum(ROLES),
  hourly_rate: z.coerce.number().int("Whole VND only").min(0).max(10_000_000),
  start_date: optionalDate,
  profile_picture_url: z.union([z.string().trim().url().startsWith("https://", "Use an https:// link"), z.literal("")]).optional().default(""),
  initial_password: passwordSchema,
});

export const staffUpdateSchema = staffCreateSchema.omit({ initial_password: true });

export const studentSchema = z.object({
  full_name: trimmed(120).min(2, "Full name is required"),
  date_of_birth: optionalDate,
  gender: z.enum(["male", "female", "other", ""]).optional().default(""),
  class_id: optionalText(40),
  parent_name: optionalText(120),
  parent_phone: phone,
  parent_email: optionalEmail,
  emergency_contact_name: optionalText(120),
  emergency_contact_phone: phone,
  enrollment_date: optionalDate,
  status: z.enum(["active", "inactive"]).default("active"),
});

export const classSchema = z.object({
  class_name: trimmed(60).min(1, "Class name is required"),
  age_group: optionalText(40),
  assigned_teacher: optionalText(40),
  status: z.enum(["active", "inactive"]).default("active"),
});

const optionalCoord = (limit: number) =>
  z.preprocess(
    (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v) : v),
    z.number({ error: "Must be a number" }).min(-limit).max(limit).nullable(),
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
  .refine((r) => r.from <= r.to, "Start date must be before end date");

/** Parses or throws a ValidationError with a readable message and per-field errors. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const issue of res.error.issues) {
    const key = issue.path.join(".") || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  throw new ValidationError(Object.values(fields)[0] ?? "Invalid input", fields);
}
