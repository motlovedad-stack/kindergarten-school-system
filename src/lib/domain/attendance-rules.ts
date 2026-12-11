import type { Attendance, GpsStatus, SchoolSettings } from "./types";
import { schoolLocalToUtcIso } from "./time";

/** A record that has a clock-in but no clock-out and is not voided/rejected. */
export function isOpen(a: Attendance): boolean {
  return !!a.clock_in_timestamp && !a.clock_out_timestamp && a.approval_status !== "void";
}

/**
 * The active shift is today's open record. Open records from earlier days are
 * "missing clock-out" exceptions and do not block a new clock-in.
 */
export function findActiveShift(records: Attendance[], today: string): Attendance | undefined {
  return records
    .filter((r) => isOpen(r) && r.attendance_date === today)
    .sort((a, b) => a.clock_in_timestamp.localeCompare(b.clock_in_timestamp))[0];
}

export function isMissingClockOut(a: Attendance, today: string): boolean {
  return isOpen(a) && a.attendance_date < today;
}

export function isGpsFlagged(a: Attendance): boolean {
  const flagged = (s: GpsStatus | "") => s !== "" && s !== "verified";
  return flagged(a.clock_in_status) || flagged(a.clock_out_status);
}

/** Approval status after a self-service clock-out. */
export function approvalAfterClockOut(
  inStatus: GpsStatus | "",
  outStatus: GpsStatus,
  settings: SchoolSettings,
): "approved" | "pending" {
  return settings.auto_approve_verified && inStatus === "verified" && outStatus === "verified"
    ? "approved"
    : "pending";
}

/** Late if clock-in is after work_start_time + grace (the center's time). Null when not configured. */
export function isLate(a: Attendance, settings: SchoolSettings): boolean | null {
  if (!settings.work_start_time || !a.clock_in_timestamp) return null;
  try {
    const start = new Date(schoolLocalToUtcIso(a.attendance_date, settings.work_start_time, settings.time_zone)).getTime();
    return new Date(a.clock_in_timestamp).getTime() > start + settings.late_grace_minutes * 60000;
  } catch {
    return null;
  }
}

export type DisplayStatus = "working" | "completed" | "missing_clock_out" | "rejected" | "void";

export function displayStatus(a: Attendance, today: string): DisplayStatus {
  if (a.approval_status === "void") return "void";
  if (a.approval_status === "rejected") return "rejected";
  if (isOpen(a)) return a.attendance_date < today ? "missing_clock_out" : "working";
  return "completed";
}
