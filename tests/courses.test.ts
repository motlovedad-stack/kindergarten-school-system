import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDriver } from "@/lib/repositories/memory/memory-driver";
import { createRepositories } from "@/lib/repositories/table-repos";
import { TABLES } from "@/lib/repositories/schema";
import { courseService, CoursesOffError, isoWeekday } from "@/lib/services/course-service";
import { settingsService } from "@/lib/services/settings-service";
import { studentService } from "@/lib/services/student-service";
import { studentAttendanceService } from "@/lib/services/student-attendance-service";
import { computeTotals } from "@/lib/domain/billing";
import { estimateSalary } from "@/lib/domain/payroll";
import { DEFAULT_SETTINGS, type Actor, type Student } from "@/lib/domain/types";
import { AuthorizationError, ConflictError, ValidationError } from "@/lib/errors";
import { addStaff, makeRepos } from "./helpers";

type Repos = ReturnType<typeof makeRepos>;

const student = (id: string, name: string, o: Partial<Student> = {}): Student => ({
  student_id: id, full_name: name, date_of_birth: "", gender: "", class_id: "", parent_name: "", parent_phone: "", parent_email: "",
  emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null, status: "active", created_at: "", updated_at: "", ...o,
});

async function centre(repos: Repos) {
  const principal = await addStaff(repos, "principal");
  const t1 = await addStaff(repos, "teacher");
  const t2 = await addStaff(repos, "teacher");
  await repos.settings.save({ ...DEFAULT_SETTINGS });
  await settingsService(repos).setCoursesEnabled(principal, true);
  const svc = courseService(repos);
  const course = await svc.saveCourse(principal, null, { name: "IELTS 6.5", subject: "English", total_sessions: 24, session_minutes: 90, fee_plan: "per_course", price: "6.000.000" });
  const cls = await svc.saveCourseClass(principal, null, { class_name: "IELTS tối 2-4", course_id: course.course_id, assigned_teacher: t1.staff_id, room: "P2", capacity: "2", start_date: "2027-01-04" });
  return { principal, t1, t2, svc, course, cls };
}

describe("courses switch", () => {
  let repos: Repos;
  beforeEach(() => { repos = makeRepos(); });

  it("is off by default and every course call says so", async () => {
    const principal = await addStaff(repos, "principal");
    const svc = courseService(repos);
    expect((await repos.settings.get()).courses_enabled).toBe(false);
    expect(await svc.enabled()).toBe(false);
    await expect(svc.listCourses(principal)).rejects.toBeInstanceOf(CoursesOffError);
    await expect(svc.saveCourse(principal, null, { name: "X" })).rejects.toBeInstanceOf(CoursesOffError);
    await expect(svc.timetable(principal, "2027-01-01", "2027-01-31")).rejects.toBeInstanceOf(CoursesOffError);
  });

  it("only someone who manages settings can switch it, and saving the settings form keeps it", async () => {
    const principal = await addStaff(repos, "principal");
    const teacher = await addStaff(repos, "teacher");
    const settings = settingsService(repos);
    await expect(settings.setCoursesEnabled(teacher, true)).rejects.toBeInstanceOf(AuthorizationError);
    await settings.setCoursesEnabled(principal, true);
    expect(await courseService(repos).enabled()).toBe(true);
    // The settings form does not send the switch; saving it must not turn courses off.
    const { courses_enabled: _omit, ...form } = { ...DEFAULT_SETTINGS, school_name: "Sunflower" };
    void _omit;
    await settings.update(principal, form, "");
    expect((await repos.settings.get()).courses_enabled).toBe(true);
    expect((await repos.adminAudit.list()).some((a) => a.new_value.includes("courses_enabled"))).toBe(true);
  });
});

describe("courses and course classes", () => {
  let repos: Repos;
  beforeEach(() => { repos = makeRepos(); });

  it("saves a course, and a package course needs its number of lessons", async () => {
    const { principal, t1, svc, course } = await centre(repos);
    expect(course).toMatchObject({ fee_plan: "per_course", price: 6000000, total_sessions: 24, status: "active" });
    await expect(svc.saveCourse(principal, null, { name: "Kids", fee_plan: "package", price: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.saveCourse(t1, null, { name: "Kids" })).rejects.toBeInstanceOf(AuthorizationError);
    const updated = await svc.saveCourse(principal, course.course_id, { name: "IELTS 7.0", fee_plan: "per_course", price: 7000000 });
    expect(updated.name).toBe("IELTS 7.0");
    expect((await svc.listCourses(t1)).map((c) => c.name)).toEqual(["IELTS 7.0"]);
  });

  it("keeps course classes out of the kindergarten screens", async () => {
    const { principal, t1, cls } = await centre(repos);
    expect(cls).toMatchObject({ kind: "course", default_tuition_fee: 0, capacity: 2, room: "P2" });
    const homeroom = await studentService(repos).saveClass(principal, null, { class_name: "Mầm", assigned_teacher: t1.staff_id, default_tuition_fee: "3500000", default_meal_fee_per_day: "30000" });
    expect((await repos.classes.findById(homeroom.class_id))?.kind).toBe("homeroom");
    expect((await studentService(repos).listClasses(principal)).map((c) => c.class_name)).toEqual(["Mầm"]);
    await expect(studentService(repos).create(principal, { full_name: "Bé Na", class_id: cls.class_id, custom_tuition_fee: "" })).rejects.toBeInstanceOf(ValidationError);
    await expect(studentService(repos).saveClass(principal, cls.class_id, { class_name: "x" })).rejects.toBeInstanceOf(ValidationError);
    const sheet = await studentAttendanceService(repos).sheet(t1, undefined, undefined, new Date("2027-01-04T02:00:00Z"));
    expect(sheet.cls?.class_id).toBe(homeroom.class_id);
  });
});

describe("timetable and lessons", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
  });

  it("knows the weekday of a date", () => {
    expect(isoWeekday("2027-01-04")).toBe(1); // a Monday
    expect(isoWeekday("2027-01-10")).toBe(7); // a Sunday
  });

  it("makes each lesson once from the weekly slots, within the class dates", async () => {
    const { principal, svc, cls, t1 } = c;
    await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
    await svc.saveSchedule(principal, cls.class_id, null, { weekday: 3, start_time: "18:00", end_time: "19:30", room: "P3" });
    // The class starts on Monday 4 January, so the lessons of the week before are not made.
    const made = await svc.generateSessions(principal, cls.class_id, "2026-12-28", "2027-01-17");
    expect(made.map((s) => `${s.date} ${s.room}`)).toEqual(["2027-01-04 P2", "2027-01-06 P3", "2027-01-11 P2", "2027-01-13 P3"]);
    expect(made.every((s) => s.teacher_id === t1.staff_id && s.status === "scheduled")).toBe(true);
    // Running it again over overlapping dates adds only Monday 18 and Wednesday 20 January.
    expect((await svc.generateSessions(principal, cls.class_id, "2027-01-01", "2027-01-20")).map((s) => s.date)).toEqual(["2027-01-18", "2027-01-20"]);
    expect((await repos.classSessions.list()).length).toBe(6);
    await expect(svc.generateSessions(principal, cls.class_id, "2027-01-01", "2027-12-31")).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a slot that clashes with the same teacher or room", async () => {
    const { principal, svc, cls, course, t1, t2 } = c;
    await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
    const other = await svc.saveCourseClass(principal, null, { class_name: "IELTS B", course_id: course.course_id, assigned_teacher: t2.staff_id });
    await expect(svc.saveSchedule(principal, other.class_id, null, { weekday: 1, start_time: "19:00", end_time: "20:00", teacher_id: t1.staff_id })).rejects.toBeInstanceOf(ConflictError);
    await expect(svc.saveSchedule(principal, other.class_id, null, { weekday: 1, start_time: "19:00", end_time: "20:00", room: "P2" })).rejects.toBeInstanceOf(ConflictError);
    // Right after the other lesson, or on another day, is fine.
    await svc.saveSchedule(principal, other.class_id, null, { weekday: 1, start_time: "19:30", end_time: "21:00", room: "P2" });
    await svc.saveSchedule(principal, other.class_id, null, { weekday: 2, start_time: "18:00", end_time: "19:30" });
    await expect(svc.saveSchedule(principal, other.class_id, null, { weekday: 2, start_time: "19:00", end_time: "18:00" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("lets only the lesson's teacher or an admin mark it held, once", async () => {
    const { principal, svc, cls, t1, t2 } = c;
    await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
    const [first, second] = await svc.generateSessions(principal, cls.class_id, "2027-01-04", "2027-01-11");
    await expect(svc.markHeld(t2, first.session_id)).rejects.toBeInstanceOf(AuthorizationError);
    const held = await svc.markHeld(t1, first.session_id, "Unit 1");
    expect(held).toMatchObject({ status: "held", note: "Unit 1" });
    expect(held.held_at).not.toBe("");
    await expect(svc.markHeld(t1, first.session_id)).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.cancelSession(t1, second.session_id, "Tết")).rejects.toBeInstanceOf(AuthorizationError);
    expect((await svc.cancelSession(principal, second.session_id, "Tết")).status).toBe("cancelled");
    const makeup = await svc.addSession(principal, cls.class_id, { date: "2027-01-16", start_time: "09:00", end_time: "10:30" });
    expect(makeup).toMatchObject({ status: "makeup", schedule_id: "", teacher_id: t1.staff_id, room: "P2" });
  });

  it("ends a weekly slot and cancels its later lessons", async () => {
    const { principal, svc, cls } = c;
    const slot = await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
    await svc.generateSessions(principal, cls.class_id, "2027-01-04", "2027-01-25");
    const { cancelled } = await svc.endSchedule(principal, slot.schedule_id, "2027-01-11");
    expect(cancelled).toBe(2);
    expect(await svc.generateSessions(principal, cls.class_id, "2027-01-04", "2027-02-28")).toHaveLength(0);
  });

  it("shows a teacher only the lessons of the classes they teach", async () => {
    const { principal, svc, cls, course, t1, t2 } = c;
    await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
    const other = await svc.saveCourseClass(principal, null, { class_name: "IELTS B", course_id: course.course_id, assigned_teacher: t2.staff_id });
    await svc.saveSchedule(principal, other.class_id, null, { weekday: 2, start_time: "18:00", end_time: "19:30" });
    await svc.generateSessions(principal, cls.class_id, "2027-01-04", "2027-01-10");
    await svc.generateSessions(principal, other.class_id, "2027-01-04", "2027-01-10");
    expect((await svc.timetable(principal, "2027-01-04", "2027-01-10")).length).toBe(2);
    expect((await svc.timetable(t1, "2027-01-04", "2027-01-10")).map((s) => s.class_id)).toEqual([cls.class_id]);
    expect((await svc.listCourseClasses(t2)).map((x) => x.class_id)).toEqual([other.class_id]);
    await expect(svc.listSchedules(t2, cls.class_id)).rejects.toBeInstanceOf(AuthorizationError);
  });
});

describe("enrollments", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  let staffActor: Actor;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
    staffActor = c.principal;
    for (const s of [student("STU-A", "An"), student("STU-B", "Bình"), student("STU-C", "Chi"), student("STU-X", "Xuân", { status: "inactive" })])
      await repos.students.create(s);
  });

  it("enrolls students up to the class size, once each", async () => {
    const { svc, cls, t1 } = c;
    const e = await svc.enroll(staffActor, { student_id: "STU-A", class_id: cls.class_id, start_date: "2027-01-04" });
    expect(e).toMatchObject({ status: "active", start_date: "2027-01-04", price_override: null });
    await expect(svc.enroll(staffActor, { student_id: "STU-A", class_id: cls.class_id })).rejects.toBeInstanceOf(ConflictError);
    await expect(svc.enroll(staffActor, { student_id: "STU-X", class_id: cls.class_id })).rejects.toBeInstanceOf(ValidationError);
    await svc.enroll(staffActor, { student_id: "STU-B", class_id: cls.class_id, price_override: "5.000.000" });
    await expect(svc.enroll(staffActor, { student_id: "STU-C", class_id: cls.class_id })).rejects.toBeInstanceOf(ConflictError); // full
    await expect(svc.enroll(t1, { student_id: "STU-C", class_id: cls.class_id })).rejects.toBeInstanceOf(AuthorizationError);
    expect((await svc.roster(t1, cls.class_id)).map((r) => r.student.full_name)).toEqual(["An", "Bình"]);
  });

  it("finishes and brings back an enrollment", async () => {
    const { svc, cls } = c;
    const e = await svc.enroll(staffActor, { student_id: "STU-A", class_id: cls.class_id });
    await svc.enroll(staffActor, { student_id: "STU-B", class_id: cls.class_id });
    const done = await svc.setEnrollmentStatus(staffActor, e.enrollment_id, "finished", "2027-03-31");
    expect(done).toMatchObject({ status: "finished", end_date: "2027-03-31" });
    expect((await svc.roster(staffActor, cls.class_id)).map((r) => r.student.student_id)).toEqual(["STU-B"]);
    await svc.enroll(staffActor, { student_id: "STU-C", class_id: cls.class_id });
    await expect(svc.setEnrollmentStatus(staffActor, e.enrollment_id, "active")).rejects.toBeInstanceOf(ConflictError); // class is full again
    await expect(svc.setEnrollmentStatus(staffActor, e.enrollment_id, "nope")).rejects.toBeInstanceOf(ValidationError);
  });

  it("does not enroll into a kindergarten class, whose roster is its students", async () => {
    const { svc, t1 } = c;
    const homeroom = await studentService(repos).saveClass(staffActor, null, { class_name: "Mầm", assigned_teacher: t1.staff_id, default_tuition_fee: "0", default_meal_fee_per_day: "0" });
    await repos.students.update("STU-A", { class_id: homeroom.class_id });
    await expect(svc.enroll(staffActor, { student_id: "STU-B", class_id: homeroom.class_id })).rejects.toBeInstanceOf(ValidationError);
    expect((await svc.roster(t1, homeroom.class_id)).map((r) => [r.student.student_id, r.enrollment])).toEqual([["STU-A", null]]);
  });
});

describe("rows saved before courses existed", () => {
  it("read as a kindergarten class and an hourly teacher, and save back the database defaults", async () => {
    const driver = new MemoryDriver();
    // Rows as they were written before the new columns (for example on Google Sheets).
    await driver.append(TABLES.classes, [{ class_id: "CLS-OLD", class_name: "Lá", age_group: "5-6", assigned_teacher: "", status: "active", default_tuition_fee: 3500000, default_meal_fee_per_day: 30000 }]);
    await driver.append(TABLES.staff, [{ staff_id: "STF-OLD", full_name: "Cô Lan", email: "", username: "lan", phone: "", job_title: "", role: "teacher", employment_status: "active", hourly_rate: 50000, start_date: "", profile_picture_url: "", created_at: "", updated_at: "" }]);
    const repos = createRepositories(driver);
    const cls = await repos.classes.findById("CLS-OLD");
    expect(cls).toMatchObject({ kind: "homeroom", course_id: "", capacity: null, teacher_session_rate: null });
    expect(await repos.staff.findById("STF-OLD")).toMatchObject({ pay_type: "hourly", session_rate: 0 });
    await repos.classes.update("CLS-OLD", { class_name: "Lá 1" });
    expect((await driver.readAll(TABLES.classes))[0]).toMatchObject({ kind: "homeroom", class_name: "Lá 1", capacity: "" });
  });

  it("keep the kindergarten fee and pay sums exactly as before", () => {
    // 3,500,000 tuition + 22 meal days x 30,000 - 2 excused days x 30,000
    expect(computeTotals({ tuition_fee: 3500000, meal_days_standard: 22, meal_fee_per_day: 30000, prev_month_excused_days: 2, other_fee: 0 }).total_amount).toBe(4100000);
    // 600 approved minutes at 50,000 an hour
    expect(estimateSalary(600, 50000)).toBe(500000);
  });
});
