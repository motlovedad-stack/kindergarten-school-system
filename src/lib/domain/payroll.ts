import type { Attendance, SchoolClass, Staff } from "./types";
import type { ClassSession } from "./courses";

export interface HoursBreakdown {
  totalMinutes: number; // all completed, non-void, non-rejected
  approvedMinutes: number;
  pendingMinutes: number;
  pendingRecords: number; // pending or missing clock-out
  days: number;
}

export function summarizeHours(records: Attendance[]): HoursBreakdown {
  let totalMinutes = 0,
    approvedMinutes = 0,
    pendingMinutes = 0,
    pendingRecords = 0;
  const days = new Set<string>();
  for (const r of records) {
    if (r.approval_status === "void" || r.approval_status === "rejected") continue;
    const mins = r.total_working_minutes ?? 0;
    if (r.clock_out_timestamp) {
      totalMinutes += mins;
      days.add(r.attendance_date);
    }
    if (r.approval_status === "approved" && r.clock_out_timestamp) approvedMinutes += mins;
    else {
      pendingRecords += 1;
      pendingMinutes += mins;
    }
  }
  return { totalMinutes, approvedMinutes, pendingMinutes, pendingRecords, days: days.size };
}

/** Estimated Salary = Approved Hours × Hourly Rate, rounded to whole VND. */
export function estimateSalary(approvedMinutes: number, hourlyRate: number): number {
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) return 0;
  return Math.round((approvedMinutes * hourlyRate) / 60);
}

export interface PayrollLine {
  staff: Staff;
  hours: HoursBreakdown;
  /** Approved hours × hourly rate (0 for a teacher paid only per lesson). */
  hourlyPay: number;
  /** Lessons taught in the period (courses only): held lessons where the person was the lesson's teacher. */
  sessionsCount: number;
  /** Pay for those lessons (0 for a teacher paid only by the hour). */
  sessionPay: number;
  /** hourlyPay + sessionPay */
  estimatedSalary: number;
}

/** The lessons a payroll counts: from the timetable, with each lesson's class (for its per-lesson rate). */
export interface PayrollLessons {
  sessions: ClassSession[];
  classes: SchoolClass[];
}

/**
 * Pay for one lesson: the class's rate for its teacher if set, else the teacher's own rate.
 * A substitute is paid at the class rate too: the rate belongs to the class, the lesson to whoever taught it.
 */
export function lessonRate(staff: Staff, cls: SchoolClass | undefined): number {
  const rate = cls?.teacher_session_rate ?? staff.session_rate ?? 0;
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/**
 * Without `lessons` (courses switched off) this is the hourly payroll exactly as before.
 * With them, held lessons in the period count for whoever taught them; a cancelled lesson pays nothing.
 * pay_type "hourly" (the default) is paid by the hour only, "per_session" by the lesson only, "both" both.
 */
export function buildPayroll(
  staff: Staff[],
  records: Attendance[],
  periodStart: string,
  periodEnd: string,
  lessons?: PayrollLessons,
): PayrollLine[] {
  const inRange = records.filter(
    (r) => r.attendance_date >= periodStart && r.attendance_date <= periodEnd,
  );
  const classes = new Map((lessons?.classes ?? []).map((c) => [c.class_id, c]));
  const held = (lessons?.sessions ?? []).filter((x) => x.status === "held" && x.date >= periodStart && x.date <= periodEnd);
  return staff.map((s) => {
    const hours = summarizeHours(inRange.filter((r) => r.staff_id === s.staff_id));
    const fullHourly = estimateSalary(hours.approvedMinutes, s.hourly_rate);
    if (!lessons) return { staff: s, hours, hourlyPay: fullHourly, sessionsCount: 0, sessionPay: 0, estimatedSalary: fullHourly };
    const payType = s.pay_type ?? "hourly";
    const mine = held.filter((x) => (x.teacher_id || classes.get(x.class_id)?.assigned_teacher || "") === s.staff_id);
    const hourlyPay = payType === "per_session" ? 0 : fullHourly;
    const sessionPay = payType === "hourly" ? 0 : mine.reduce((sum, x) => sum + lessonRate(s, classes.get(x.class_id)), 0);
    return { staff: s, hours, hourlyPay, sessionsCount: mine.length, sessionPay, estimatedSalary: hourlyPay + sessionPay };
  });
}
