import { beforeEach, describe, expect, it } from "vitest";
import { billingService } from "@/lib/services/billing-service";
import { courseService } from "@/lib/services/course-service";
import { payrollService } from "@/lib/services/payroll-service";
import { settingsService } from "@/lib/services/settings-service";
import { staffService } from "@/lib/services/staff-service";
import { computeTotals, parentMessage } from "@/lib/domain/billing";
import { lessonsUsed, latestLessonMarks, monthEnd, usesLesson } from "@/lib/domain/course-fees";
import { buildPayroll } from "@/lib/domain/payroll";
import { DEFAULT_SETTINGS, type Actor, type SchoolClass, type Student } from "@/lib/domain/types";
import type { ClassSession } from "@/lib/domain/courses";
import { ConflictError, ValidationError } from "@/lib/errors";
import { addStaff, FakeAuth, makeRepos } from "./helpers";

type Repos = ReturnType<typeof makeRepos>;

const student = (id: string, name: string, o: Partial<Student> = {}): Student => ({
  student_id: id, full_name: name, date_of_birth: "", gender: "", class_id: "", parent_name: "", parent_phone: "", parent_email: "",
  emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null, status: "active", created_at: "", updated_at: "", ...o,
});

const KINDERGARTEN: SchoolClass = {
  class_id: "CLS-K", class_name: "Mầm", age_group: "3-4", assigned_teacher: "", status: "active", default_tuition_fee: 3500000, default_meal_fee_per_day: 35000,
};

// Early January 2027 in Vietnam: December's lessons are over.
const JAN_2 = new Date("2027-01-02T03:00:00Z");
const JAN_10 = new Date("2027-01-10T03:00:00Z");

/**
 * A centre with a kindergarten class and four course classes, one for each way of charging:
 * monthly (STU-K, also in the kindergarten class), per lesson and package (STU-X), per course (STU-Y).
 */
async function centre(repos: Repos) {
  const principal = await addStaff(repos, "principal");
  const t1 = await addStaff(repos, "teacher", { pay_type: "per_session", session_rate: 250000 });
  const t2 = await addStaff(repos, "teacher", { pay_type: "both", session_rate: 200000, hourly_rate: 0 });
  await repos.settings.save({ ...DEFAULT_SETTINGS });
  await repos.classes.create(KINDERGARTEN);
  await settingsService(repos).setCoursesEnabled(principal, true);
  const svc = courseService(repos);
  const monthly = await svc.saveCourse(principal, null, { name: "Kids English", fee_plan: "monthly", price: "1.200.000" });
  const perLesson = await svc.saveCourse(principal, null, { name: "Speaking club", fee_plan: "per_session", price: "200.000" });
  const pkg = await svc.saveCourse(principal, null, { name: "IELTS 1-1", fee_plan: "package", price: "2.000.000", package_sessions: 10 });
  const perCourse = await svc.saveCourse(principal, null, { name: "IELTS 6.5", fee_plan: "per_course", price: "6.000.000" });
  const mk = async (name: string, course_id: string, extra: Record<string, unknown> = {}) =>
    svc.saveCourseClass(principal, null, { class_name: name, course_id, assigned_teacher: t1.staff_id, ...extra });
  const mClass = await mk("Kids A", monthly.course_id);
  const pClass = await mk("Club T7", perLesson.course_id);
  const gClass = await mk("IELTS 1-1 An", pkg.course_id, { teacher_session_rate: "300000" });
  const cClass = await mk("IELTS tối", perCourse.course_id);
  for (const s of [student("STU-K", "Bé Kim", { class_id: "CLS-K" }), student("STU-X", "Xuân"), student("STU-Y", "Yến")]) await repos.students.create(s);
  await svc.enroll(principal, { student_id: "STU-K", class_id: mClass.class_id, start_date: "2026-12-01" });
  await svc.enroll(principal, { student_id: "STU-X", class_id: pClass.class_id, start_date: "2026-12-01" });
  await svc.enroll(principal, { student_id: "STU-X", class_id: gClass.class_id, start_date: "2026-12-01" });
  await svc.enroll(principal, { student_id: "STU-Y", class_id: cClass.class_id, start_date: "2026-12-01" });
  // Saturdays in December 2026: the 5th, 12th, 19th and 26th.
  await svc.saveSchedule(principal, pClass.class_id, null, { weekday: 6, start_time: "09:00", end_time: "10:30" });
  await svc.saveSchedule(principal, gClass.class_id, null, { weekday: 6, start_time: "14:00", end_time: "15:00" });
  const pLessons = await svc.generateSessions(principal, pClass.class_id, "2026-12-01", "2026-12-31");
  const gLessons = await svc.generateSessions(principal, gClass.class_id, "2026-12-01", "2026-12-31");
  const enrollment = async (studentId: string, classId: string) => (await repos.enrollments.list()).find((e) => e.student_id === studentId && e.class_id === classId)!;
  return { principal, t1, t2, svc, mClass, pClass, gClass, cClass, pLessons, gLessons, enrollment };
}

/** Xuân's December: present, present, excused, unexcused, in both classes. */
async function markDecember(repos: Repos, c: Awaited<ReturnType<typeof centre>>) {
  const statuses = ["present", "present", "excused_absent", "unexcused_absent"] as const;
  for (const lessons of [c.pLessons, c.gLessons])
    for (const [i, l] of lessons.entries()) await c.svc.saveLessonAttendance(c.principal, { sessionId: l.session_id, entries: [{ studentId: "STU-X", status: statuses[i] }] }, JAN_2);
}

describe("course fees on monthly invoices", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
    await markDecember(repos, c);
  });

  it("adds a monthly fee and last month's used lessons, and bills a course-only student", async () => {
    const billing = billingService(repos);
    const res = await billing.generate(c.principal, "2027-01", JAN_2);
    expect(res).toMatchObject({ created: 2, skippedExisting: 0, linesAdded: 2, skippedPaid: 0 });
    // Yến's course is billed per course, from the class page: the monthly run has nothing for her.
    expect(res.skippedNoClass).toEqual(["Yến"]);

    const invoices = await repos.invoices.list();
    const kim = invoices.find((i) => i.student_id === "STU-K")!;
    const xuan = invoices.find((i) => i.student_id === "STU-X")!;
    const lines = await repos.invoiceLines.list();
    const kimLines = lines.filter((l) => l.invoice_id === kim.id);
    expect(kimLines.map((l) => [l.description, l.quantity, l.unit_price, l.amount])).toEqual([["Kids A", 1, 1200000, 1200000]]);
    expect(kim.class_id).toBe("CLS-K");
    expect(kim.total_amount).toBe(computeTotals(kim).total_amount + 1200000);

    // Two present and one unexcused lesson count (the default); the excused one does not.
    const xuanLines = lines.filter((l) => l.invoice_id === xuan.id);
    expect(xuanLines.map((l) => [l.description, l.quantity, l.unit_price, l.amount])).toEqual([["Club T7", 3, 200000, 600000]]);
    expect(xuan).toMatchObject({ class_id: "", tuition_fee: 0, meal_fee_total: 0, total_amount: 600000 });

    // Running it again changes nothing.
    expect(await billing.generate(c.principal, "2027-01", JAN_2)).toMatchObject({ created: 0, skippedExisting: 2, linesAdded: 0 });
    expect(await repos.invoiceLines.list()).toHaveLength(2);
  });

  it("follows the centre's choice for unexcused absences", async () => {
    await settingsService(repos).setUnexcusedUsesSession(c.principal, false);
    await billingService(repos).generate(c.principal, "2027-01", JAN_2);
    const xuan = (await repos.invoices.list()).find((i) => i.student_id === "STU-X")!;
    expect(xuan.total_amount).toBe(400000);
  });

  it("adds new lines to an unpaid invoice but never changes a paid one", async () => {
    const billing = billingService(repos);
    await billing.generate(c.principal, "2027-01", JAN_2);
    const inv = (s: string) => repos.invoices.list().then((l) => l.find((i) => i.student_id === s)!);
    await billing.setPaid(c.principal, (await inv("STU-X")).id, true);
    // Kim and Xuân both join another monthly class after the run.
    const other = await c.svc.saveCourseClass(c.principal, null, { class_name: "Kids B", course_id: (await repos.classes.findById(c.mClass.class_id))!.course_id! });
    await c.svc.enroll(c.principal, { student_id: "STU-K", class_id: other.class_id, start_date: "2027-01-05", price_override: "900000" });
    await c.svc.enroll(c.principal, { student_id: "STU-X", class_id: other.class_id, start_date: "2027-01-05" });
    const before = (await inv("STU-X")).total_amount;
    expect(await billing.generate(c.principal, "2027-01", JAN_10)).toMatchObject({ created: 0, linesAdded: 1, skippedPaid: 1 });
    const kim = await inv("STU-K");
    expect(kim.total_amount).toBe(computeTotals(kim).total_amount + 1200000 + 900000);
    expect((await inv("STU-X")).total_amount).toBe(before);
  });

  it("keeps the course lines in the total when an invoice is edited", async () => {
    const billing = billingService(repos);
    await billing.generate(c.principal, "2027-01", JAN_2);
    const kim = (await repos.invoices.list()).find((i) => i.student_id === "STU-K")!;
    const edited = await billing.edit(c.principal, kim.id, { tuition_fee: "3000000", meal_days_standard: 20, prev_month_excused_days: 0, other_fee: "-200000" });
    expect(edited.total_amount).toBe(3000000 + 20 * 35000 - 200000 + 1200000);
  });

  it("lists each line in the parent message, and a course-only invoice without meals", async () => {
    const billing = billingService(repos);
    await billing.generate(c.principal, "2027-01", JAN_2);
    const { items } = await billing.list(c.principal, { month: "2027-01" });
    const kim = items.find((i) => i.invoice.student_id === "STU-K")!;
    const xuan = items.find((i) => i.invoice.student_id === "STU-X")!;
    expect(kim.message).toContain("- Học phí: 3.500.000đ");
    expect(kim.message).toContain("- Kids A: 1.200.000đ");
    expect(xuan.className).toBe("Club T7");
    expect(xuan.message).toContain("- Club T7: 600.000đ (3 buổi × 200.000đ)");
    expect(xuan.message).not.toContain("Tiền ăn");
    expect(xuan.message).toContain("TỔNG CỘNG: 600.000đ");
    const english = parentMessage(xuan.invoice, "Xuân", "Club T7", { ...DEFAULT_SETTINGS, country: "PH", currency: "PHP" }, false, xuan.lines);
    expect(english).toContain("(3 lessons ×");
    expect(english).not.toContain("Meals");
    // The class filter finds course invoices through their lines.
    expect((await billing.list(c.principal, { month: "2027-01", classId: c.pClass.class_id })).items.map((i) => i.invoice.student_id)).toEqual(["STU-X"]);
  });
});

describe("per-course fees, packages and free lessons", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
  });

  it("bills a per-course fee once, on this month's invoice", async () => {
    const billing = billingService(repos);
    const e = await c.enrollment("STU-Y", c.cClass.class_id);
    const { invoice, line } = await billing.chargeEnrollment(c.principal, e.enrollment_id, "fee", JAN_10);
    expect(invoice).toMatchObject({ student_id: "STU-Y", billing_month: "2027-01", class_id: "", total_amount: 6000000 });
    expect(line).toMatchObject({ amount: 6000000, sessions: 0, description: "IELTS tối" });
    await expect(billing.chargeEnrollment(c.principal, e.enrollment_id, "fee", JAN_10)).rejects.toBeInstanceOf(ConflictError);
    expect((await billing.enrollmentFees(c.principal, c.cClass.class_id)).get(e.enrollment_id)).toEqual({ billed: true, balance: null });
    // The monthly run then finds Yến's invoice and leaves it as it is.
    expect(await billing.generate(c.principal, "2027-01", JAN_10)).toMatchObject({ skippedExisting: 1 });
    expect((await repos.invoices.findById(invoice.id))!.total_amount).toBe(6000000);
  });

  it("refuses fees the monthly run adds, and free lessons outside packages", async () => {
    const billing = billingService(repos);
    const monthly = await c.enrollment("STU-K", c.mClass.class_id);
    await expect(billing.chargeEnrollment(c.principal, monthly.enrollment_id, "fee", JAN_10)).rejects.toBeInstanceOf(ValidationError);
    const perCourse = await c.enrollment("STU-Y", c.cClass.class_id);
    await expect(billing.chargeEnrollment(c.principal, perCourse.enrollment_id, "free", JAN_10)).rejects.toBeInstanceOf(ValidationError);
  });

  it("counts package lessons bought and used, lists students running low, and gives free lessons", async () => {
    const billing = billingService(repos);
    const e = await c.enrollment("STU-X", c.gClass.class_id);
    expect((await billing.enrollmentFees(c.principal, c.gClass.class_id)).get(e.enrollment_id)?.balance).toEqual({ bought: 0, used: 0, left: 0 });
    expect((await billing.lowPackages(c.principal)).map((r) => r.studentName)).toEqual(["Xuân"]);

    await billing.chargeEnrollment(c.principal, e.enrollment_id, "fee", new Date("2026-12-01T03:00:00Z"));
    await markDecember(repos, c);
    // 10 bought; present ×2 and unexcused ×1 used, excused not.
    expect((await billing.enrollmentFees(c.principal, c.gClass.class_id)).get(e.enrollment_id)?.balance).toEqual({ bought: 10, used: 3, left: 7 });
    expect(await billing.lowPackages(c.principal)).toEqual([]);

    // December's invoice is paid: a free lesson still goes on it, another package does not.
    const dec = (await repos.invoices.list()).find((i) => i.billing_month === "2026-12")!;
    expect(dec.total_amount).toBe(2000000);
    await billing.setPaid(c.principal, dec.id, true);
    const DEC_20 = new Date("2026-12-20T03:00:00Z");
    await expect(billing.chargeEnrollment(c.principal, e.enrollment_id, "fee", DEC_20)).rejects.toBeInstanceOf(ConflictError);
    const free = await billing.chargeEnrollment(c.principal, e.enrollment_id, "free", DEC_20);
    expect(free.line).toMatchObject({ amount: 0, sessions: 1 });
    expect(free.invoice.total_amount).toBe(2000000);
    expect((await billing.enrollmentFees(c.principal, c.gClass.class_id)).get(e.enrollment_id)?.balance?.left).toBe(8);

    // A voided invoice's lessons no longer count.
    await repos.invoices.update(dec.id, { status: "void" });
    expect((await billing.enrollmentFees(c.principal, c.gClass.class_id)).get(e.enrollment_id)?.balance).toEqual({ bought: 0, used: 3, left: -3 });
  });

  it("puts a homeroom student's course fee on an invoice like the monthly run would make", async () => {
    const billing = billingService(repos);
    const pkgCourse = (await repos.classes.findById(c.gClass.class_id))!.course_id!;
    const g2 = await c.svc.saveCourseClass(c.principal, null, { class_name: "IELTS 1-1 Kim", course_id: pkgCourse });
    const e = await c.svc.enroll(c.principal, { student_id: "STU-K", class_id: g2.class_id });
    const { invoice } = await billing.chargeEnrollment(c.principal, e.enrollment_id, "fee", JAN_10);
    expect(invoice).toMatchObject({ class_id: "CLS-K", tuition_fee: 3500000 });
    expect(invoice.total_amount).toBe(computeTotals(invoice).total_amount + 2000000);
    // The monthly run adds Kim's monthly class to the same invoice instead of making a second one.
    expect(await billing.generate(c.principal, "2027-01", JAN_10)).toMatchObject({ created: 0, skippedExisting: 1, linesAdded: 1 });
    const after = (await repos.invoices.list()).filter((i) => i.student_id === "STU-K");
    expect(after).toHaveLength(1);
    expect(after[0].total_amount).toBe(computeTotals(after[0]).total_amount + 2000000 + 1200000);
  });

  it("needs courses switched on", async () => {
    const e = await c.enrollment("STU-Y", c.cClass.class_id);
    await settingsService(repos).setCoursesEnabled(c.principal, false);
    await expect(billingService(repos).chargeEnrollment(c.principal, e.enrollment_id, "fee", JAN_10)).rejects.toBeInstanceOf(ValidationError);
    expect(await billingService(repos).lowPackages(c.principal)).toEqual([]);
  });
});

describe("with courses switched off", () => {
  it("bills exactly as before, even with course data in the database", async () => {
    const repos = makeRepos();
    const c = await centre(repos);
    await markDecember(repos, c);
    await settingsService(repos).setCoursesEnabled(c.principal, false);
    const res = await billingService(repos).generate(c.principal, "2027-01", JAN_2);
    expect(res).toEqual({ created: 1, skippedExisting: 0, skippedNoClass: ["Xuân", "Yến"] });
    const [kim] = await repos.invoices.list();
    expect(kim.total_amount).toBe(computeTotals(kim).total_amount);
    expect(await repos.invoiceLines.list()).toEqual([]);
    const { items } = await billingService(repos).list(c.principal, { month: "2027-01" });
    expect(items[0].message).not.toContain("Kids A");

    const pay = await payrollService(repos).preview(c.principal, "2026-12-01", "2026-12-31");
    expect(pay.every((l) => l.sessionsCount === 0 && l.sessionPay === 0 && l.estimatedSalary === l.hourlyPay)).toBe(true);
    const saved = await payrollService(repos).generate(c.principal, "2026-12-01", "2026-12-31");
    expect(saved.every((r) => !("sessions_count" in r) && !("session_pay" in r))).toBe(true);
  });
});

describe("pay per lesson", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
  });

  it("pays held lessons to whoever taught them, at the class rate or their own", async () => {
    const { principal, t1, t2, svc, pLessons, gLessons } = c;
    // t1 holds three club lessons (own rate 250.000) and two 1-1 lessons (class rate 300.000); one club lesson is cancelled.
    for (const l of [pLessons[0], pLessons[1], pLessons[2], gLessons[0], gLessons[1]]) await svc.markHeld(principal, l.session_id);
    await svc.cancelSession(principal, pLessons[3].session_id, "Nghỉ lễ");
    // t2 substitutes in a make-up 1-1 lesson: paid at the class rate.
    const sub = await svc.addSession(principal, c.gClass.class_id, { date: "2026-12-30", start_time: "14:00", end_time: "15:00", teacher_id: t2.staff_id });
    await svc.markHeld(principal, sub.session_id);

    const lines = await payrollService(repos).preview(principal, "2026-12-01", "2026-12-31");
    const of = (a: Actor) => lines.find((l) => l.staff.staff_id === a.staff_id)!;
    expect(of(t1)).toMatchObject({ sessionsCount: 5, sessionPay: 3 * 250000 + 2 * 300000, hourlyPay: 0, estimatedSalary: 1350000 });
    expect(of(t2)).toMatchObject({ sessionsCount: 1, sessionPay: 300000, estimatedSalary: 300000 });
    // The principal is paid by the hour (the default): no lesson pay.
    expect(of(principal)).toMatchObject({ sessionsCount: 0, sessionPay: 0 });

    const saved = await payrollService(repos).generate(principal, "2026-12-01", "2026-12-31");
    expect(saved.find((r) => r.staff_id === t1.staff_id)).toMatchObject({ sessions_count: 5, session_pay: 1350000, estimated_salary: 1350000 });
  });

  it("works the same in the pure function, and without lessons is the hourly payroll", async () => {
    const staff = [(await repos.staff.findById(c.t1.staff_id))!];
    const session: ClassSession = {
      session_id: "LSN-1", class_id: "CLS-X", schedule_id: "", date: "2026-12-05", start_time: "09:00", end_time: "10:00", room: "",
      teacher_id: "", status: "held", note: "", held_at: "", created_at: "", updated_at: "",
    };
    const cls = { ...KINDERGARTEN, class_id: "CLS-X", kind: "course" as const, assigned_teacher: c.t1.staff_id };
    // A lesson with no teacher of its own is the class teacher's.
    expect(buildPayroll(staff, [], "2026-12-01", "2026-12-31", { sessions: [session], classes: [cls] })[0]).toMatchObject({ sessionsCount: 1, sessionPay: 250000 });
    expect(buildPayroll(staff, [], "2026-12-01", "2026-12-31")[0]).toMatchObject({ sessionsCount: 0, sessionPay: 0, estimatedSalary: 0 });
  });

  it("keeps a person's pay fields when a form leaves them out", async () => {
    const auth = new FakeAuth();
    const svc = staffService(repos, auth);
    const t1 = (await repos.staff.findById(c.t1.staff_id))!;
    await svc.update(c.principal, t1.staff_id, { full_name: t1.full_name, username: t1.username, email: t1.email, phone: "", job_title: "", role: "teacher", hourly_rate: 120000 });
    expect(await repos.staff.findById(t1.staff_id)).toMatchObject({ hourly_rate: 120000, pay_type: "per_session", session_rate: 250000 });
    await svc.update(c.principal, t1.staff_id, { full_name: t1.full_name, username: t1.username, email: t1.email, phone: "", job_title: "", role: "teacher", hourly_rate: 120000, pay_type: "both", session_rate: "280.000" });
    expect(await repos.staff.findById(t1.staff_id)).toMatchObject({ pay_type: "both", session_rate: 280000 });
  });
});

describe("fee rules", () => {
  it("decides which marks use a lesson", () => {
    expect([usesLesson("present", false), usesLesson("excused_absent", true), usesLesson("unexcused_absent", true), usesLesson("unexcused_absent", false)]).toEqual([true, false, true, false]);
    expect(monthEnd("2027-02")).toBe("2027-02-28");
    expect(monthEnd("2026-12")).toBe("2026-12-31");
  });

  it("counts the latest mark per lesson and skips cancelled lessons and other classes", () => {
    const s = (id: string, o: Partial<ClassSession> = {}): ClassSession => ({
      session_id: id, class_id: "C1", schedule_id: "", date: "2026-12-05", start_time: "", end_time: "", room: "", teacher_id: "", status: "held", note: "", held_at: "", created_at: "", updated_at: "", ...o,
    });
    const sessions = new Map([s("L1"), s("L2", { status: "cancelled" }), s("L3", { class_id: "C2" }), s("L4", { date: "2027-01-02" })].map((x) => [x.session_id, x]));
    const mark = (session_id: string, status: "present" | "excused_absent", updated_at: string) => ({
      id: `${session_id}-${updated_at}`, student_id: "S", class_id: "C1", date: "2026-12-05", status, note: "", marked_by: "", updated_at, session_id,
    });
    const marks = latestLessonMarks([mark("L1", "excused_absent", "1"), mark("L1", "present", "2"), mark("L2", "present", "1"), mark("L3", "present", "1"), mark("L4", "present", "1"), { ...mark("L1", "present", "3"), session_id: "" }]);
    expect(lessonsUsed({ studentId: "S", classId: "C1", from: "2026-12-01", to: "2026-12-31", marks, sessions, unexcusedUsesLesson: true })).toBe(1);
  });
});
