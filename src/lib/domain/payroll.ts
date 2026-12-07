import type { Attendance, Staff } from "./types";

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
  estimatedSalary: number;
}

export function buildPayroll(
  staff: Staff[],
  records: Attendance[],
  periodStart: string,
  periodEnd: string,
): PayrollLine[] {
  const inRange = records.filter(
    (r) => r.attendance_date >= periodStart && r.attendance_date <= periodEnd,
  );
  return staff.map((s) => {
    const hours = summarizeHours(inRange.filter((r) => r.staff_id === s.staff_id));
    return { staff: s, hours, estimatedSalary: estimateSalary(hours.approvedMinutes, s.hourly_rate) };
  });
}

export function formatVnd(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + " đ";
}
