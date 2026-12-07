export const SCHOOL_TIME_ZONE = "Asia/Ho_Chi_Minh";

const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: SCHOOL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Vietnam local calendar date (YYYY-MM-DD) for a UTC instant. */
export function vnDate(instant: Date | string | number = new Date()): string {
  return dateFmt.format(new Date(instant));
}

/** HH:MM in Vietnam time. */
export function vnTime(instant: Date | string | number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SCHOOL_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(instant));
}

export function vnDateTime(instant: Date | string | number): string {
  return `${vnDate(instant)} ${vnTime(instant)}`;
}

/** Human date like "Thứ Hai, 07/12/2026" in Vietnam time. */
export function vnLongDate(instant: Date | string | number = new Date(), locale = "vi-VN"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: SCHOOL_TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(instant));
}

/**
 * Converts a Vietnam local date + time ("2026-12-05", "07:30") into a UTC ISO string.
 * Vietnam has no DST, it is always UTC+7.
 */
export function vnLocalToUtcIso(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("Invalid date or time format");
  }
  const d = new Date(`${date}T${time}:00+07:00`);
  if (Number.isNaN(d.getTime())) throw new Error("Invalid date or time");
  return d.toISOString();
}

export function minutesBetween(startIso: string, endIso: string): number {
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  return Math.max(0, Math.round(ms / 60000));
}

export function formatMinutes(mins: number | null | undefined): string {
  if (mins == null || Number.isNaN(mins)) return "–";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Adds days to a YYYY-MM-DD string. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the ISO week containing date (YYYY-MM-DD). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0
  return addDays(date, -dow);
}

export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}
