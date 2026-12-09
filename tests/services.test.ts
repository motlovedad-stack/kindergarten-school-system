import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { attendanceService } from "@/lib/services/attendance-service";
import { staffService } from "@/lib/services/staff-service";
import { accountService } from "@/lib/services/account-service";
import { payrollService } from "@/lib/services/payroll-service";
import { studentService } from "@/lib/services/student-service";
import { settingsService } from "@/lib/services/settings-service";
import { AuthorizationError, ConflictError, ValidationError } from "@/lib/errors";
import { addStaff, atSchool, configureSchool, FakeAuth, farAway, makeRepos } from "./helpers";

// 2026-12-05 07:30 Vietnam time
const morning = new Date("2026-12-05T00:30:00Z");
const afternoon = new Date("2026-12-05T09:00:00Z");

describe("attendance: clock in/out", () => {
  let repos: ReturnType<typeof makeRepos>;
  let svc: ReturnType<typeof attendanceService>;
  beforeEach(async () => {
    repos = makeRepos();
    svc = attendanceService(repos);
    await configureSchool(repos);
  });

  it("records a verified clock-in and clock-out and auto-approves", async () => {
    const t = await addStaff(repos, "teacher");
    const a = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    expect(a.record.clock_in_status).toBe("verified");
    expect(a.record.attendance_date).toBe("2026-12-05");
    expect(a.record.clock_in_timestamp).toBe(morning.toISOString());
    const b = await svc.clockOut(t, { reading: atSchool(afternoon), clientRequestId: randomUUID() }, afternoon);
    expect(b.record.total_working_minutes).toBe(510);
    expect(b.record.approval_status).toBe("approved");
    const audit = await repos.attendanceAudit.list();
    expect(audit.map((x) => x.action)).toEqual(["clock_in", "clock_out"]);
  });

  it("flags outside-radius readings for review instead of rejecting", async () => {
    const t = await addStaff(repos, "teacher");
    const a = await svc.clockIn(t, { reading: farAway(morning), clientRequestId: randomUUID() }, morning);
    expect(a.record.clock_in_status).toBe("outside_radius");
    expect(a.record.clock_in_distance).toBeGreaterThan(5000);
    const b = await svc.clockOut(t, { reading: atSchool(afternoon), clientRequestId: randomUUID() }, afternoon);
    expect(b.record.approval_status).toBe("pending");
  });

  it("records clock-in even when location permission is denied", async () => {
    const t = await addStaff(repos, "teacher");
    const a = await svc.clockIn(t, { reading: { latitude: null, longitude: null, accuracy: null, positionTimestamp: null, error: "permission_denied" }, clientRequestId: randomUUID() }, morning);
    expect(a.record.clock_in_status).toBe("location_unavailable");
  });

  it("blocks double clock-in and clock-out without clock-in", async () => {
    const t = await addStaff(repos, "teacher");
    await expect(svc.clockOut(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning)).rejects.toBeInstanceOf(ConflictError);
    await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    await expect(svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning)).rejects.toBeInstanceOf(ConflictError);
  });

  it("is idempotent for repeated submissions with the same request id", async () => {
    const t = await addStaff(repos, "teacher");
    const id = randomUUID();
    const first = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: id }, morning);
    const second = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: id }, morning);
    expect(second.alreadyRecorded).toBe(true);
    expect(second.record.attendance_id).toBe(first.record.attendance_id);
    expect((await repos.attendance.list()).length).toBe(1);
  });

  it("handles concurrent taps without creating two open shifts", async () => {
    const t = await addStaff(repos, "teacher");
    const results = await Promise.allSettled([
      svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning),
      svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning),
    ]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    const open = (await repos.attendance.list()).filter((r) => !r.clock_out_timestamp && r.approval_status !== "void");
    expect(open.length).toBe(1);
  });

  it("treats yesterday's open record as missing clock-out, not blocking", async () => {
    const t = await addStaff(repos, "teacher");
    const yesterday = new Date("2026-12-04T00:30:00Z");
    await svc.clockIn(t, { reading: atSchool(yesterday), clientRequestId: randomUUID() }, yesterday);
    const r = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    expect(r.record.attendance_date).toBe("2026-12-05");
    const dash = await svc.myDashboard(t, morning);
    expect(dash.missingClockOuts.length).toBe(1);
  });

  it("rejects inactive staff", async () => {
    const t = await addStaff(repos, "teacher", { employment_status: "inactive" });
    await expect(svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning)).rejects.toBeInstanceOf(AuthorizationError);
  });
});

describe("attendance: admin", () => {
  let repos: ReturnType<typeof makeRepos>;
  let svc: ReturnType<typeof attendanceService>;
  beforeEach(async () => {
    repos = makeRepos();
    svc = attendanceService(repos);
    await configureSchool(repos);
  });

  it("teachers cannot use admin functions", async () => {
    const t = await addStaff(repos, "teacher");
    await expect(svc.list(t, {})).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.todayOverview(t)).rejects.toBeInstanceOf(AuthorizationError);
    const { record } = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    await expect(svc.correct(t, record.attendance_id, { date: "2026-12-05", clockIn: "07:00", clockOut: "16:00", approval: "approved", reason: "x" })).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.review(t, record.attendance_id, "approve", "")).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("corrects with a reason and keeps an audit of the original", async () => {
    const admin = await addStaff(repos, "admin");
    const t = await addStaff(repos, "teacher");
    const { record } = await svc.clockIn(t, { reading: farAway(morning), clientRequestId: randomUUID() }, morning);
    await expect(svc.correct(admin, record.attendance_id, { date: "2026-12-05", clockIn: "07:30", clockOut: "16:00", approval: "approved", reason: " " })).rejects.toBeInstanceOf(ValidationError);
    const updated = await svc.correct(admin, record.attendance_id, { date: "2026-12-05", clockIn: "07:30", clockOut: "16:00", approval: "approved", reason: "Forgot to clock out" });
    expect(updated.total_working_minutes).toBe(510);
    const { audit } = await svc.detail(admin, record.attendance_id);
    const corr = audit.find((a) => a.action === "correct")!;
    expect(corr.reason).toBe("Forgot to clock out");
    expect(JSON.parse(corr.old_value).clock_out_timestamp).toBe("");
    expect(JSON.parse(corr.new_value).approval_status).toBe("approved");
    expect(corr.changed_by).toBe(admin.user_id);
  });

  it("admins cannot approve their own records but the principal can", async () => {
    const admin = await addStaff(repos, "admin");
    const principal = await addStaff(repos, "principal");
    await svc.clockIn(admin, { reading: farAway(morning), clientRequestId: randomUUID() }, morning);
    const { record } = await svc.clockOut(admin, { reading: atSchool(afternoon), clientRequestId: randomUUID() }, afternoon);
    await expect(svc.review(admin, record.attendance_id, "approve", "")).rejects.toBeInstanceOf(AuthorizationError);
    const ok = await svc.review(principal, record.attendance_id, "approve", "Checked with admin");
    expect(ok.approval_status).toBe("approved");
  });

  it("adds manual attendance with reason and blocks overlaps", async () => {
    const admin = await addStaff(repos, "admin");
    const t = await addStaff(repos, "teacher");
    const r = await svc.createManual(admin, { staffId: t.staff_id, date: "2026-12-03", clockIn: "07:30", clockOut: "11:30", reason: "Phone broken", approve: true });
    expect(r.total_working_minutes).toBe(240);
    expect(r.source).toBe("manual");
    await expect(svc.createManual(admin, { staffId: t.staff_id, date: "2026-12-03", clockIn: "10:00", clockOut: "12:00", reason: "dup", approve: true })).rejects.toBeInstanceOf(ConflictError);
    await expect(svc.createManual(admin, { staffId: t.staff_id, date: "2026-12-03", clockIn: "14:00", clockOut: "13:00", reason: "bad", approve: true })).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejection requires a reason; approval requires clock-out", async () => {
    const admin = await addStaff(repos, "admin");
    const t = await addStaff(repos, "teacher");
    const { record } = await svc.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    await expect(svc.review(admin, record.attendance_id, "approve", "")).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.review(admin, record.attendance_id, "reject", "")).rejects.toBeInstanceOf(ValidationError);
  });

  it("today overview counts states", async () => {
    const admin = await addStaff(repos, "admin");
    const t1 = await addStaff(repos, "teacher");
    const t2 = await addStaff(repos, "teacher");
    await addStaff(repos, "teacher");
    await svc.clockIn(t1, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    await svc.clockIn(t2, { reading: farAway(morning), clientRequestId: randomUUID() }, morning);
    await svc.clockOut(t2, { reading: farAway(afternoon), clientRequestId: randomUUID() }, afternoon);
    const o = await svc.todayOverview(admin, afternoon);
    expect(o.total).toBe(4);
    expect(o.working.length).toBe(1);
    expect(o.clockedOut.length).toBe(1);
    expect(o.notIn.length).toBe(2);
    expect(o.gpsExceptions.length).toBe(1);
  });
});

describe("staff and accounts", () => {
  let repos: ReturnType<typeof makeRepos>;
  let auth: FakeAuth;
  beforeEach(() => {
    repos = makeRepos();
    auth = new FakeAuth();
  });
  const input = (o: Record<string, unknown> = {}) => ({
    full_name: "Nguyen Thi Lan", email: "lan@school.test", username: "Lan.Nguyen", phone: "0901 234 567",
    job_title: "Teacher", role: "teacher", hourly_rate: "150000", start_date: "2026-09-01", initial_password: "Welcome123", ...o,
  });

  it("admin creates a staff account; teacher logs in with username or email", async () => {
    const admin = await addStaff(repos, "admin");
    const staff = await staffService(repos, auth).create(admin, input());
    expect(staff.username).toBe("lan.nguyen");
    expect(staff.hourly_rate).toBe(150000);
    const user = await repos.users.findByStaffId(staff.staff_id);
    expect(user?.must_change_password).toBe(true);
    // No password data in the business store
    expect(JSON.stringify(await repos.users.list())).not.toContain("Welcome123");
    expect(JSON.stringify(await repos.adminAudit.list())).not.toContain("Welcome123");

    const acc = accountService(repos, auth);
    expect((await acc.login("LAN.NGUYEN", "Welcome123")).ok).toBe(true);
    expect((await acc.login("lan@school.test", "Welcome123")).ok).toBe(true);
    const bad = await acc.login("lan.nguyen", "nope");
    const unknown = await acc.login("nobody", "nope");
    expect(bad.ok).toBe(false);
    expect(!bad.ok && !unknown.ok && bad.error === unknown.error).toBe(true); // no account enumeration
  });

  it("staff without email gets an internal login address", async () => {
    const admin = await addStaff(repos, "admin");
    const staff = await staffService(repos, auth).create(admin, input({ email: "", username: "minh" }));
    const user = await repos.users.findByStaffId(staff.staff_id);
    expect(user?.email).toBe("minh@staff.invalid");
    expect((await accountService(repos, auth).login("minh", "Welcome123")).ok).toBe(true);
  });

  it("validates input and uniqueness", async () => {
    const admin = await addStaff(repos, "admin");
    const svc = staffService(repos, auth);
    await expect(svc.create(admin, input({ username: "a" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.create(admin, input({ initial_password: "short" }))).rejects.toBeInstanceOf(ValidationError);
    await svc.create(admin, input());
    await expect(svc.create(admin, input({ email: "other@school.test" }))).rejects.toBeInstanceOf(ConflictError);
  });

  it("admins cannot create principals; teachers cannot manage staff", async () => {
    const admin = await addStaff(repos, "admin");
    const teacher = await addStaff(repos, "teacher");
    const svc = staffService(repos, auth);
    await expect(svc.create(admin, input({ role: "principal" }))).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.create(teacher, input())).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.list(teacher)).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("deactivation blocks login but keeps attendance history", async () => {
    const admin = await addStaff(repos, "admin");
    const svc = staffService(repos, auth);
    const staff = await svc.create(admin, input());
    await svc.setActive(admin, staff.staff_id, false, "Left the school");
    expect((await accountService(repos, auth).login("lan.nguyen", "Welcome123")).ok).toBe(false);
    expect((await repos.staff.findById(staff.staff_id))?.employment_status).toBe("inactive");
    await expect(svc.setActive(admin, admin.staff_id, false, "x")).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("change password requires the current password; reset flow works", async () => {
    const admin = await addStaff(repos, "admin");
    const staff = await staffService(repos, auth).create(admin, input());
    const user = (await repos.users.findByStaffId(staff.staff_id))!;
    const actor = { school_id: "SCH-1", user_id: user.user_id, staff_id: staff.staff_id, role: "teacher" as const, email: user.email, username: user.username, full_name: staff.full_name };
    const acc = accountService(repos, auth);
    await expect(acc.changePassword(actor, "wrong", "NewPass123", "NewPass123")).rejects.toBeInstanceOf(ValidationError);
    await acc.changePassword(actor, "Welcome123", "NewPass123", "NewPass123");
    expect((await repos.users.findById(user.user_id))?.must_change_password).toBe(false);
    expect((await acc.login("lan.nguyen", "NewPass123")).ok).toBe(true);

    await acc.requestPasswordReset("lan.nguyen");
    const token = [...auth.resetTokens.keys()][0];
    await acc.completePasswordReset(token, "Another123", "Another123");
    expect((await acc.login("lan@school.test", "Another123")).ok).toBe(true);
    await expect(acc.completePasswordReset(token, "Another123", "Another123")).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("payroll, students, settings", () => {
  it("payroll uses only approved hours", async () => {
    const repos = makeRepos();
    await configureSchool(repos);
    const admin = await addStaff(repos, "admin");
    const t = await addStaff(repos, "teacher", { hourly_rate: 120000 });
    const att = attendanceService(repos);
    await att.clockIn(t, { reading: atSchool(morning), clientRequestId: randomUUID() }, morning);
    await att.clockOut(t, { reading: atSchool(afternoon), clientRequestId: randomUUID() }, afternoon); // 510 min approved
    await att.createManual(admin, { staffId: t.staff_id, date: "2026-12-03", clockIn: "08:00", clockOut: "10:00", reason: "x", approve: false }); // pending
    const pay = payrollService(repos);
    const lines = await pay.preview(admin, "2026-12-01", "2026-12-31");
    const line = lines.find((l) => l.staff.staff_id === t.staff_id)!;
    expect(line.hours.approvedMinutes).toBe(510);
    expect(line.hours.pendingRecords).toBe(1);
    expect(line.estimatedSalary).toBe(1020000);
    const rows = await pay.generate(admin, "2026-12-01", "2026-12-31");
    expect(rows.length).toBeGreaterThan(0);
    await expect(pay.preview(t, "2026-12-01", "2026-12-31")).rejects.toBeInstanceOf(AuthorizationError);
    await expect(pay.preview(admin, "2026-12-31", "2026-12-01")).rejects.toBeInstanceOf(ValidationError);
  });

  it("students are restricted to admins", async () => {
    const repos = makeRepos();
    const admin = await addStaff(repos, "admin");
    const teacher = await addStaff(repos, "teacher");
    const svc = studentService(repos);
    const cls = await svc.saveClass(admin, null, { class_name: "Sunflowers", age_group: "3-4" });
    const s = await svc.create(admin, { full_name: "Be An", class_id: cls.class_id, parent_phone: "0901234567" });
    expect((await svc.list(admin, { q: "be an" })).length).toBe(1);
    await expect(svc.list(teacher)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.create(admin, { full_name: "X Y", class_id: "CLS-nope" })).rejects.toBeInstanceOf(ValidationError);
    const audit = JSON.stringify(await repos.adminAudit.list());
    expect(audit).not.toContain("0901234567");
    expect(s.student_id).toMatch(/^STU-/);
  });

  it("settings validate coordinates and audit changes", async () => {
    const repos = makeRepos();
    const admin = await addStaff(repos, "admin");
    const svc = settingsService(repos);
    const base = await svc.get(admin);
    await expect(svc.update(admin, { ...base, school_latitude: "10.7", school_longitude: "" }, "")).rejects.toBeInstanceOf(ValidationError);
    const next = await svc.update(admin, { ...base, school_latitude: "10.7769", school_longitude: "106.7009", attendance_radius_m: "150", auto_approve_verified: "true", work_start_time: "07:30" }, "Initial setup");
    expect(next.attendance_radius_m).toBe(150);
    expect((await repos.settings.get()).school_latitude).toBe(10.7769);
    expect((await repos.adminAudit.list()).length).toBe(1);
  });
});
