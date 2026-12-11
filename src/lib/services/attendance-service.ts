import type { Repositories } from "../repositories/types";
import type { Actor, ApprovalStatus, Attendance, GpsReading, GpsStatus } from "../domain/types";
import { evaluateGps, type GpsVerdict } from "../domain/geo";
import { approvalAfterClockOut, displayStatus, findActiveShift, isGpsFlagged, isLate, isMissingClockOut, isOpen } from "../domain/attendance-rules";
import { minutesBetween, schoolDate, schoolLocalToUtcIso, schoolTime } from "../domain/time";
import { newId, ID_PREFIX } from "../domain/ids";
import { AuthorizationError, ConflictError, ValidationError, AppError } from "../errors";
import { NotFoundError } from "../repositories/driver";
import { assertCan, diff, withLock } from "./util";
import { auditAttendance } from "./audit";
import { log } from "../logger";

const MAX_SHIFT_MINUTES = 16 * 60;

export interface ClockResult {
  record: Attendance;
  verdict: GpsVerdict;
  alreadyRecorded?: boolean;
}

export function attendanceService(repos: Repositories) {
  async function activeStaffOrThrow(staffId: string) {
    const staff = await repos.staff.findById(staffId);
    if (!staff || staff.employment_status !== "active") throw new AuthorizationError("Hồ sơ nhân sự của bạn không còn hoạt động.");
    return staff;
  }

  /** Admins may not approve or correct their own records; the principal may. */
  function assertNotSelfReview(actor: Actor, record: Attendance) {
    if (record.staff_id === actor.staff_id && actor.role !== "principal")
      throw new AuthorizationError("Bạn không thể tự sửa hoặc duyệt chấm công của mình. Hãy nhờ hiệu trưởng.");
  }

  /** The center's time zone: "today" and typed times mean the center's own clock. */
  async function zone() {
    return (await repos.settings.get()).time_zone;
  }

  return {
    async clockIn(actor: Actor, input: { reading: GpsReading; clientRequestId: string }, now = new Date()): Promise<ClockResult> {
      assertCan(actor, "attendance:self");
      await activeStaffOrThrow(actor.staff_id);
      return withLock(`clock:${actor.staff_id}`, async () => {
        const settings = await repos.settings.get();
        const today = schoolDate(now, settings.time_zone);
        const records = await repos.attendance.listByStaff(actor.staff_id, { fresh: true });

        const replay = records.find((r) => r.client_request_id && r.client_request_id === input.clientRequestId);
        if (replay)
          return { record: replay, verdict: { status: (replay.clock_in_status || "location_unavailable") as GpsStatus, distance: replay.clock_in_distance, reasons: [] }, alreadyRecorded: true };

        const active = findActiveShift(records, today);
        if (active) throw new ConflictError(`You are already clocked in since ${schoolTime(active.clock_in_timestamp, settings.time_zone)}. Clock out first.`);

        const verdict = evaluateGps(input.reading, settings, now.getTime());
        const ts = now.toISOString();
        const record: Attendance = {
          attendance_id: newId(ID_PREFIX.attendance, now.getTime()),
          staff_id: actor.staff_id,
          attendance_date: today,
          clock_in_timestamp: ts,
          clock_in_latitude: input.reading.latitude,
          clock_in_longitude: input.reading.longitude,
          clock_in_accuracy: input.reading.accuracy != null ? Math.round(input.reading.accuracy) : null,
          clock_in_distance: verdict.distance,
          clock_in_status: verdict.status,
          clock_out_timestamp: "",
          clock_out_latitude: null,
          clock_out_longitude: null,
          clock_out_accuracy: null,
          clock_out_distance: null,
          clock_out_status: "",
          total_working_minutes: null,
          approval_status: "pending",
          source: "self",
          client_request_id: input.clientRequestId,
          clock_out_request_id: "",
          notes: verdict.reasons.length ? `Clock-in: ${verdict.reasons.join("; ")}` : "",
          created_at: ts,
          updated_at: ts,
        };
        await repos.attendance.create(record);
        await auditAttendance(repos, { attendance_id: record.attendance_id, action: "clock_in", old: null, new: { clock_in_timestamp: ts, clock_in_status: verdict.status, clock_in_distance: verdict.distance }, by: actor.user_id, at: now });

        // Write-then-verify: another server instance may have raced us. Keep the earliest open record.
        const after = (await repos.attendance.listByStaff(actor.staff_id, { fresh: true })).filter((r) => isOpen(r) && r.attendance_date === today);
        if (after.length > 1) {
          after.sort((a, b) => a.clock_in_timestamp.localeCompare(b.clock_in_timestamp) || a.attendance_id.localeCompare(b.attendance_id));
          const keeper = after[0];
          if (keeper.attendance_id !== record.attendance_id) {
            await repos.attendance.update(record.attendance_id, { approval_status: "void", updated_at: new Date().toISOString() });
            await auditAttendance(repos, { attendance_id: record.attendance_id, action: "void_duplicate", old: { approval_status: "pending" }, new: { approval_status: "void" }, by: "system", reason: `Duplicate of ${keeper.attendance_id}` });
            log.warn("attendance.duplicate_voided", { attendance_id: record.attendance_id, keeper: keeper.attendance_id });
            return { record: keeper, verdict, alreadyRecorded: true };
          }
        }
        log.info("attendance.clock_in", { attendance_id: record.attendance_id, status: verdict.status });
        return { record, verdict };
      });
    },

    async clockOut(actor: Actor, input: { reading: GpsReading; clientRequestId: string }, now = new Date()): Promise<ClockResult> {
      assertCan(actor, "attendance:self");
      await activeStaffOrThrow(actor.staff_id);
      return withLock(`clock:${actor.staff_id}`, async () => {
        const settings = await repos.settings.get();
        const today = schoolDate(now, settings.time_zone);
        const records = await repos.attendance.listByStaff(actor.staff_id, { fresh: true });
        const replay = records.find((r) => r.clock_out_request_id && r.clock_out_request_id === input.clientRequestId);
        if (replay)
          return { record: replay, verdict: { status: (replay.clock_out_status || "location_unavailable") as GpsStatus, distance: replay.clock_out_distance, reasons: [] }, alreadyRecorded: true };

        const active = findActiveShift(records, today);
        if (!active) throw new ConflictError("Hôm nay bạn chưa chấm công vào nên không thể chấm công ra.");

        const verdict = evaluateGps(input.reading, settings, now.getTime());
        const ts = now.toISOString();
        const minutes = minutesBetween(active.clock_in_timestamp, ts);
        const patch: Partial<Attendance> = {
          clock_out_timestamp: ts,
          clock_out_latitude: input.reading.latitude,
          clock_out_longitude: input.reading.longitude,
          clock_out_accuracy: input.reading.accuracy != null ? Math.round(input.reading.accuracy) : null,
          clock_out_distance: verdict.distance,
          clock_out_status: verdict.status,
          total_working_minutes: minutes,
          approval_status: approvalAfterClockOut(active.clock_in_status, verdict.status, settings),
          clock_out_request_id: input.clientRequestId,
          notes: [active.notes, verdict.reasons.length ? `Clock-out: ${verdict.reasons.join("; ")}` : ""].filter(Boolean).join(" | "),
          updated_at: ts,
        };
        const updated = await repos.attendance.update(active.attendance_id, patch);
        const d = diff(active, updated);
        await auditAttendance(repos, { attendance_id: active.attendance_id, action: "clock_out", old: d.old, new: d.new, by: actor.user_id, at: now });
        log.info("attendance.clock_out", { attendance_id: active.attendance_id, status: verdict.status, minutes });
        return { record: updated, verdict };
      });
    },

    async myDashboard(actor: Actor, now = new Date()) {
      assertCan(actor, "attendance:self");
      const settings = await repos.settings.get();
      const today = schoolDate(now, settings.time_zone);
      const records = (await repos.attendance.listByStaff(actor.staff_id)).filter((r) => r.approval_status !== "void");
      records.sort((a, b) => b.clock_in_timestamp.localeCompare(a.clock_in_timestamp));
      const active = findActiveShift(records, today) ?? null;
      const todays = records.filter((r) => r.attendance_date === today);
      const completedMinutes = todays.reduce((s, r) => s + (r.clock_out_timestamp && r.approval_status !== "rejected" ? r.total_working_minutes ?? 0 : 0), 0);
      return {
        today,
        active,
        todays,
        completedMinutesToday: completedMinutes,
        missingClockOuts: records.filter((r) => isMissingClockOut(r, today)),
        history: records.slice(0, 30),
        records,
        settings,
      };
    },

    async todayOverview(actor: Actor, now = new Date()) {
      assertCan(actor, "attendance:manage");
      const [staff, settings, all] = await Promise.all([repos.staff.list(), repos.settings.get(), repos.attendance.list()]);
      const today = schoolDate(now, settings.time_zone);
      const teachers = staff.filter((s) => s.employment_status === "active");
      const todays = all.filter((r) => r.attendance_date === today && r.approval_status !== "void");
      const byStaff = new Map<string, Attendance[]>();
      for (const r of todays) byStaff.set(r.staff_id, [...(byStaff.get(r.staff_id) ?? []), r]);
      const working = teachers.filter((t) => (byStaff.get(t.staff_id) ?? []).some(isOpen));
      const notIn = teachers.filter((t) => !byStaff.has(t.staff_id));
      const clockedOut = teachers.filter((t) => {
        const rs = byStaff.get(t.staff_id) ?? [];
        return rs.length > 0 && !rs.some(isOpen);
      });
      const late = settings.work_start_time
        ? teachers.filter((t) => {
            const first = (byStaff.get(t.staff_id) ?? []).sort((a, b) => a.clock_in_timestamp.localeCompare(b.clock_in_timestamp))[0];
            return first ? isLate(first, settings) === true : false;
          })
        : null;
      const missingClockOuts = all.filter((r) => isMissingClockOut(r, today));
      const gpsExceptions = all.filter((r) => r.approval_status === "pending" && isGpsFlagged(r));
      const pendingReview = all.filter((r) => r.approval_status === "pending" && !isOpen(r));
      return { today, total: teachers.length, working, notIn, clockedOut, late, missingClockOuts, gpsExceptions, pendingReview, todays, staff };
    },

    async list(actor: Actor, f: { from?: string; to?: string; staffId?: string; status?: string; gps?: string; approval?: string }, now = new Date()) {
      assertCan(actor, "attendance:manage");
      const today = schoolDate(now, await zone());
      let rows = await repos.attendance.list();
      if (f.from) rows = rows.filter((r) => r.attendance_date >= f.from!);
      if (f.to) rows = rows.filter((r) => r.attendance_date <= f.to!);
      if (f.staffId) rows = rows.filter((r) => r.staff_id === f.staffId);
      if (f.approval) rows = rows.filter((r) => r.approval_status === f.approval);
      else rows = rows.filter((r) => r.approval_status !== "void");
      if (f.status) rows = rows.filter((r) => displayStatus(r, today) === f.status);
      if (f.gps === "flagged") rows = rows.filter(isGpsFlagged);
      else if (f.gps === "verified") rows = rows.filter((r) => !isGpsFlagged(r));
      else if (f.gps) rows = rows.filter((r) => r.clock_in_status === f.gps || r.clock_out_status === f.gps);
      rows.sort((a, b) => b.attendance_date.localeCompare(a.attendance_date) || b.clock_in_timestamp.localeCompare(a.clock_in_timestamp));
      return rows;
    },

    async detail(actor: Actor, id: string) {
      assertCan(actor, "attendance:manage");
      const record = await repos.attendance.findById(id);
      if (!record) throw new NotFoundError("bản ghi chấm công");
      const [audit, staff, users] = await Promise.all([repos.attendanceAudit.list(), repos.staff.findById(record.staff_id), repos.users.list()]);
      return {
        record,
        staff,
        audit: audit.filter((a) => a.attendance_id === id).sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
        users,
      };
    },

    async correct(
      actor: Actor,
      id: string,
      input: { date: string; clockIn: string; clockOut: string; approval: ApprovalStatus; notes?: string; reason: string },
    ) {
      assertCan(actor, "attendance:manage");
      if (!input.reason.trim()) throw new ValidationError("A reason is required for every correction.");
      const current = await repos.attendance.findById(id);
      if (!current) throw new NotFoundError("bản ghi chấm công");
      assertNotSelfReview(actor, current);
      const next = buildTimes(input.date, input.clockIn, input.clockOut, await zone());
      const updated = await repos.attendance.update(id, {
        attendance_date: input.date,
        clock_in_timestamp: next.in,
        clock_out_timestamp: next.out,
        total_working_minutes: next.minutes,
        approval_status: input.approval,
        notes: input.notes ?? current.notes,
        updated_at: new Date().toISOString(),
      });
      const d = diff(current, updated);
      if (Object.keys(d.new).length === 0) return updated;
      await auditAttendance(repos, { attendance_id: id, action: "correct", old: d.old, new: d.new, by: actor.user_id, reason: input.reason.trim() });
      return updated;
    },

    async createManual(
      actor: Actor,
      input: { staffId: string; date: string; clockIn: string; clockOut: string; notes?: string; reason: string; approve: boolean },
    ) {
      assertCan(actor, "attendance:manage");
      if (!input.reason.trim()) throw new ValidationError("A reason is required when adding attendance manually.");
      const staff = await repos.staff.findById(input.staffId);
      if (!staff) throw new ValidationError("Không tìm thấy nhân sự.");
      if (input.staffId === actor.staff_id && actor.role !== "principal")
        throw new AuthorizationError("Bạn không thể tự thêm chấm công cho mình. Hãy nhờ hiệu trưởng.");
      const t = buildTimes(input.date, input.clockIn, input.clockOut, await zone());
      const ts = new Date().toISOString();
      const overlapping = (await repos.attendance.listByStaff(input.staffId, { fresh: true })).filter(
        (r) => r.approval_status !== "void" && r.approval_status !== "rejected" && overlaps(r, t.in, t.out),
      );
      if (overlapping.length) throw new ConflictError("Trùng giờ với một bản ghi chấm công đã có của nhân sự này. Hãy sửa bản ghi đó.");
      const record: Attendance = {
        attendance_id: newId(ID_PREFIX.attendance),
        staff_id: input.staffId,
        attendance_date: input.date,
        clock_in_timestamp: t.in,
        clock_in_latitude: null, clock_in_longitude: null, clock_in_accuracy: null, clock_in_distance: null,
        clock_in_status: "",
        clock_out_timestamp: t.out,
        clock_out_latitude: null, clock_out_longitude: null, clock_out_accuracy: null, clock_out_distance: null,
        clock_out_status: "",
        total_working_minutes: t.minutes,
        approval_status: input.approve ? "approved" : "pending",
        source: "manual",
        client_request_id: "",
        clock_out_request_id: "",
        notes: input.notes ?? "",
        created_at: ts,
        updated_at: ts,
      };
      await repos.attendance.create(record);
      await auditAttendance(repos, { attendance_id: record.attendance_id, action: "create_manual", old: null, new: record, by: actor.user_id, reason: input.reason.trim() });
      return record;
    },

    async review(actor: Actor, id: string, decision: "approve" | "reject", reason: string) {
      assertCan(actor, "attendance:manage");
      const current = await repos.attendance.findById(id);
      if (!current) throw new NotFoundError("bản ghi chấm công");
      assertNotSelfReview(actor, current);
      if (decision === "reject" && !reason.trim()) throw new ValidationError("Vui lòng nhập lý do từ chối.");
      if (decision === "approve" && !current.clock_out_timestamp)
        throw new ValidationError("Bản ghi chưa có giờ ra. Hãy sửa giờ ra trước.");
      if (current.approval_status === "void") throw new ConflictError("Không thể duyệt bản ghi trùng đã hủy.");
      const status: ApprovalStatus = decision === "approve" ? "approved" : "rejected";
      if (current.approval_status === status) return current;
      const updated = await repos.attendance.update(id, { approval_status: status, updated_at: new Date().toISOString() });
      await auditAttendance(repos, { attendance_id: id, action: decision, old: { approval_status: current.approval_status }, new: { approval_status: status }, by: actor.user_id, reason: reason.trim() });
      return updated;
    },
  };
}

function buildTimes(date: string, clockIn: string, clockOut: string, tz: string) {
  let inIso: string, outIso = "";
  try {
    inIso = schoolLocalToUtcIso(date, clockIn, tz);
    if (clockOut) outIso = schoolLocalToUtcIso(date, clockOut, tz);
  } catch {
    throw new ValidationError("Vui lòng nhập ngày và giờ hợp lệ (HH:MM).");
  }
  if (outIso && outIso <= inIso) throw new ValidationError("Giờ ra phải sau giờ vào.");
  const minutes = outIso ? minutesBetween(inIso, outIso) : null;
  if (minutes != null && minutes > MAX_SHIFT_MINUTES) throw new ValidationError("A shift cannot be longer than 16 hours.");
  if (new Date(inIso).getTime() > Date.now() + 5 * 60000) throw new ValidationError("Không thể chấm công cho thời điểm tương lai.");
  return { in: inIso, out: outIso, minutes };
}

function overlaps(r: Attendance, inIso: string, outIso: string) {
  const rIn = r.clock_in_timestamp;
  const rOut = r.clock_out_timestamp || r.clock_in_timestamp;
  const end = outIso || inIso;
  return rIn < end && inIso < rOut;
}

export { AppError };
