import { DEFAULT_TIME_ZONE } from "./locale";

/**
 * Every helper here takes the center's IANA time zone (settings.time_zone). It defaults to Vietnam,
 * which is what every center used before time zones became a setting.
 */
export const SCHOOL_TIME_ZONE = DEFAULT_TIME_ZONE;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(locale: string, tz: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${tz}|${JSON.stringify(opts)}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { ...opts, timeZone: tz });
    formatters.set(key, f);
  }
  return f;
}

/** The center's local calendar date (YYYY-MM-DD) for a UTC instant. */
export function schoolDate(instant: Date | string | number = new Date(), tz: string = DEFAULT_TIME_ZONE): string {
  return formatter("en-CA", tz, { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
}

/** HH:MM in the center's time zone. */
export function schoolTime(instant: Date | string | number, tz: string = DEFAULT_TIME_ZONE): string {
  return formatter("en-GB", tz, { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(instant));
}

/** HH:MM:SS in the center's time zone (the live clock on the clock-in screen). */
export function schoolClock(instant: Date | string | number, tz: string = DEFAULT_TIME_ZONE): string {
  return formatter("en-GB", tz, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(instant));
}

export function schoolDateTime(instant: Date | string | number, tz: string = DEFAULT_TIME_ZONE): string {
  return `${schoolDate(instant, tz)} ${schoolTime(instant, tz)}`;
}

/** Human date like "Thứ Hai, 07/12/2026" in the center's time zone. */
export function schoolLongDate(instant: Date | string | number = new Date(), locale = "vi-VN", tz: string = DEFAULT_TIME_ZONE): string {
  return formatter(locale, tz, { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(instant));
}

/** Minutes the zone is ahead of UTC at a given instant (420 for Vietnam, 480 for Manila). */
export function zoneOffsetMinutes(utcMs: number, tz: string = DEFAULT_TIME_ZONE): number {
  const parts = formatter("en-US", tz, {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/**
 * Converts a local date + time at the center ("2026-12-05", "07:30") into a UTC ISO string.
 * Works for zones with daylight saving too: the offset is looked up for that day, not assumed.
 */
export function schoolLocalToUtcIso(date: string, time: string, tz: string = DEFAULT_TIME_ZONE): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("Invalid date or time format");
  }
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) throw new Error("Invalid date or time");
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(wall);
  if (check.getUTCDate() !== d || check.getUTCMonth() !== mo - 1) throw new Error("Invalid date or time");
  let utc = wall - zoneOffsetMinutes(wall, tz) * 60000;
  const second = wall - zoneOffsetMinutes(utc, tz) * 60000;
  if (second !== utc) utc = second;
  return new Date(utc).toISOString();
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
