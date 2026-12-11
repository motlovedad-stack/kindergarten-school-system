import { describe, expect, it } from "vitest";
import { distanceMeters, evaluateGps } from "@/lib/domain/geo";
import { minutesBetween, schoolDate, schoolLocalToUtcIso, schoolTime, weekStart, formatMinutes } from "@/lib/domain/time";
import { estimateSalary, summarizeHours, buildPayroll } from "@/lib/domain/payroll";
import { can } from "@/lib/domain/permissions";
import { DEFAULT_SETTINGS, type Attendance } from "@/lib/domain/types";
import { decodeRow, encodeRow, TABLES } from "@/lib/repositories/schema";
import { colLetter } from "@/lib/repositories/sheets/sheets-driver";
import { newId } from "@/lib/domain/ids";

const settings = { ...DEFAULT_SETTINGS, school_latitude: 10.7769, school_longitude: 106.7009 };

describe("geo", () => {
  it("computes haversine distance", () => {
    // ~111 m per 0.001 deg latitude
    expect(Math.round(distanceMeters(10.7769, 106.7009, 10.7779, 106.7009))).toBeGreaterThan(105);
    expect(Math.round(distanceMeters(10.7769, 106.7009, 10.7779, 106.7009))).toBeLessThan(115);
    expect(distanceMeters(1, 1, 1, 1)).toBe(0);
  });
  const now = 1_800_000_000_000;
  it("verifies a good reading inside the radius", () => {
    const v = evaluateGps({ latitude: 10.7770, longitude: 106.7009, accuracy: 20, positionTimestamp: now }, settings, now);
    expect(v.status).toBe("verified");
    expect(v.distance).toBeLessThan(20);
  });
  it("flags outside radius but still returns the distance", () => {
    const v = evaluateGps({ latitude: 10.7800, longitude: 106.7009, accuracy: 20, positionTimestamp: now }, settings, now);
    expect(v.status).toBe("outside_radius");
    expect(v.distance).toBeGreaterThan(300);
  });
  it("flags low accuracy, stale and missing readings", () => {
    expect(evaluateGps({ latitude: 10.777, longitude: 106.7009, accuracy: 500, positionTimestamp: now }, settings, now).status).toBe("low_accuracy");
    expect(evaluateGps({ latitude: 10.777, longitude: 106.7009, accuracy: 10, positionTimestamp: now - 600_000 }, settings, now).status).toBe("stale_position");
    const v = evaluateGps({ latitude: null, longitude: null, accuracy: null, positionTimestamp: null, error: "permission_denied" }, settings, now);
    expect(v.status).toBe("location_unavailable");
    expect(v.reasons[0]).toContain("permission_denied");
  });
  it("flags when the school location is not configured", () => {
    const v = evaluateGps({ latitude: 10.777, longitude: 106.7009, accuracy: 10, positionTimestamp: now }, DEFAULT_SETTINGS, now);
    expect(v.status).toBe("outside_radius");
    expect(v.distance).toBeNull();
  });
});

describe("time (Asia/Ho_Chi_Minh)", () => {
  it("uses the Vietnam calendar date", () => {
    expect(schoolDate("2026-12-04T17:30:00Z")).toBe("2026-12-05"); // 00:30 next day in VN
    expect(schoolDate("2026-12-04T16:59:00Z")).toBe("2026-12-04");
    expect(schoolTime("2026-12-05T00:15:00Z")).toBe("07:15");
  });
  it("converts local to UTC", () => {
    expect(schoolLocalToUtcIso("2026-12-05", "07:30")).toBe("2026-12-05T00:30:00.000Z");
    expect(() => schoolLocalToUtcIso("2026-12-05", "7:30")).toThrow();
  });
  it("misc helpers", () => {
    expect(minutesBetween("2026-12-05T00:00:00Z", "2026-12-05T08:30:00Z")).toBe(510);
    expect(weekStart("2026-12-05")).toBe("2026-11-30"); // Saturday -> Monday
    expect(formatMinutes(125)).toBe("2h 05m");
  });
});

describe("payroll", () => {
  const rec = (o: Partial<Attendance>): Attendance => ({
    attendance_id: newId("ATT"), staff_id: "S1", attendance_date: "2026-12-01",
    clock_in_timestamp: "2026-12-01T01:00:00Z", clock_in_latitude: null, clock_in_longitude: null,
    clock_in_accuracy: null, clock_in_distance: null, clock_in_status: "verified",
    clock_out_timestamp: "2026-12-01T05:00:00Z", clock_out_latitude: null, clock_out_longitude: null,
    clock_out_accuracy: null, clock_out_distance: null, clock_out_status: "verified",
    total_working_minutes: 240, approval_status: "approved", source: "self", client_request_id: "",
    clock_out_request_id: "", notes: "", created_at: "", updated_at: "", ...o,
  });
  it("only pays approved minutes and counts pending", () => {
    const h = summarizeHours([
      rec({}),
      rec({ approval_status: "pending", total_working_minutes: 60 }),
      rec({ approval_status: "rejected", total_working_minutes: 600 }),
      rec({ approval_status: "void", total_working_minutes: 600 }),
      rec({ clock_out_timestamp: "", total_working_minutes: null, approval_status: "pending" }),
    ]);
    expect(h.approvedMinutes).toBe(240);
    expect(h.totalMinutes).toBe(300);
    expect(h.pendingRecords).toBe(2);
  });
  it("estimates salary = approved hours x rate", () => {
    expect(estimateSalary(90, 120000)).toBe(180000);
    expect(estimateSalary(0, 120000)).toBe(0);
  });
  it("filters by period", () => {
    const staff = [{ staff_id: "S1", hourly_rate: 100000 } as never];
    const lines = buildPayroll(staff, [rec({}), rec({ attendance_date: "2026-11-30" })], "2026-12-01", "2026-12-31");
    expect(lines[0].hours.approvedMinutes).toBe(240);
    expect(lines[0].estimatedSalary).toBe(400000);
  });
});

describe("permissions", () => {
  it("teachers cannot manage", () => {
    expect(can("teacher", "attendance:manage")).toBe(false);
    expect(can("teacher", "attendance:self")).toBe(true);
    expect(can("admin", "staff:manage_principal")).toBe(false);
    expect(can("principal", "staff:manage_principal")).toBe(true);
  });
});

describe("schema encoding", () => {
  it("round-trips typed values and blanks", () => {
    const raw = encodeRow(TABLES.attendance, { attendance_id: "A", clock_in_latitude: 10.5, clock_out_latitude: null, total_working_minutes: 30 });
    expect(raw.clock_out_latitude).toBe("");
    const back = decodeRow<Attendance>(TABLES.attendance, raw);
    expect(back.clock_in_latitude).toBe(10.5);
    expect(back.clock_out_latitude).toBeNull();
    expect(back.notes).toBe("");
  });
  it("decodes sheet strings", () => {
    const u = decodeRow<{ must_change_password: boolean }>(TABLES.users, { must_change_password: "TRUE" });
    expect(u.must_change_password).toBe(true);
  });
  it("column letters", () => {
    expect(colLetter(0)).toBe("A");
    expect(colLetter(25)).toBe("Z");
    expect(colLetter(26)).toBe("AA");
  });
  it("ids are unique and prefixed", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId("ATT")));
    expect(ids.size).toBe(1000);
    expect([...ids][0]).toMatch(/^ATT-[0-9A-Z]{20}$/);
  });
});
