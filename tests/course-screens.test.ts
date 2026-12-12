import { beforeEach, describe, expect, it } from "vitest";
import { courseService } from "@/lib/services/course-service";
import { settingsService } from "@/lib/services/settings-service";
import { studentService } from "@/lib/services/student-service";
import { studentAttendanceService } from "@/lib/services/student-attendance-service";
import { latestPerStudentDate } from "@/lib/domain/billing";
import { DEFAULT_SETTINGS, type Student, type StudentAttendance } from "@/lib/domain/types";
import { AuthorizationError, ValidationError } from "@/lib/errors";
import { addStaff, makeRepos } from "./helpers";

type Repos = ReturnType<typeof makeRepos>;

const student = (id: string, name: string, o: Partial<Student> = {}): Student => ({
  student_id: id, full_name: name, date_of_birth: "", gender: "", class_id: "", parent_name: "", parent_phone: "", parent_email: "",
  emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null, status: "active", created_at: "", updated_at: "", ...o,
});

// 19:00 in Vietnam on Monday 4 January 2027, the day of the first lesson.
const MON_EVENING = new Date("2027-01-04T12:00:00Z");

async function centre(repos: Repos) {
  const principal = await addStaff(repos, "principal");
  const t1 = await addStaff(repos, "teacher");
  const t2 = await addStaff(repos, "teacher");
  await repos.settings.save({ ...DEFAULT_SETTINGS });
  await settingsService(repos).setCoursesEnabled(principal, true);
  const svc = courseService(repos);
  const course = await svc.saveCourse(principal, null, { name: "IELTS 6.5", fee_plan: "per_course", price: "6.000.000" });
  const cls = await svc.saveCourseClass(principal, null, { class_name: "IELTS tối 2-4", course_id: course.course_id, assigned_teacher: t1.staff_id, room: "P2", start_date: "2027-01-04" });
  await svc.saveSchedule(principal, cls.class_id, null, { weekday: 1, start_time: "18:00", end_time: "19:30" });
  const [first, second] = await svc.generateSessions(principal, cls.class_id, "2027-01-04", "2027-01-11");
  for (const s of [student("STU-A", "An"), student("STU-B", "Bình"), student("STU-C", "Chi")]) await repos.students.create(s);
  await svc.enroll(principal, { student_id: "STU-A", class_id: cls.class_id, start_date: "2027-01-04" });
  await svc.enroll(principal, { student_id: "STU-B", class_id: cls.class_id, start_date: "2027-01-04" });
  return { principal, t1, t2, svc, cls, first, second };
}

describe("attendance for one lesson", () => {
  let repos: Repos;
  let c: Awaited<ReturnType<typeof centre>>;
  beforeEach(async () => {
    repos = makeRepos();
    c = await centre(repos);
  });

  it("lists the enrolled students, present by default, and saves one row each", async () => {
    const { t1, svc, first, cls } = c;
    const sheet = await svc.lessonSheet(t1, first.session_id);
    expect(sheet.rows.map((r) => [r.student.full_name, r.status, r.saved])).toEqual([["An", "present", false], ["Bình", "present", false]]);
    expect(sheet.lastSaved).toBeNull();

    const saved = await svc.saveLessonAttendance(t1, {
      sessionId: first.session_id,
      entries: [{ studentId: "STU-A", status: "present" }, { studentId: "STU-B", status: "excused_absent", note: "Ốm" }],
    }, MON_EVENING);
    expect(saved).toMatchObject({ created: 2, updated: 0, counts: { present: 1, excused_absent: 1, unexcused_absent: 0 } });
    const rows = await repos.studentAttendance.list();
    expect(rows.every((r) => r.session_id === first.session_id && r.class_id === cls.class_id && r.date === "2027-01-04" && r.marked_by === t1.staff_id)).toBe(true);

    // Saving again changes only the row that changed.
    const again = await svc.saveLessonAttendance(t1, {
      sessionId: first.session_id,
      entries: [{ studentId: "STU-A", status: "unexcused_absent" }, { studentId: "STU-B", status: "excused_absent", note: "Ốm" }],
    }, MON_EVENING);
    expect(again).toMatchObject({ created: 0, updated: 1 });
    expect(await repos.studentAttendance.list()).toHaveLength(2);
    const after = await svc.lessonSheet(t1, first.session_id);
    expect(after.rows.map((r) => [r.student.student_id, r.status, r.note, r.saved])).toEqual([["STU-A", "unexcused_absent", "", true], ["STU-B", "excused_absent", "Ốm", true]]);
    expect(after.lastSaved?.by).toBe("Person " + t1.staff_id.replace("STF-", ""));
  });

  it("keeps a finished student who was already marked, and refuses a student not in the class", async () => {
    const { principal, t1, svc, first } = c;
    await svc.saveLessonAttendance(t1, { sessionId: first.session_id, entries: [{ studentId: "STU-B", status: "present" }] }, MON_EVENING);
    const enrollment = (await repos.enrollments.list()).find((e) => e.student_id === "STU-B")!;
    await svc.setEnrollmentStatus(principal, enrollment.enrollment_id, "finished", "2027-01-05");
    expect((await svc.lessonSheet(t1, first.session_id)).rows.map((r) => r.student.student_id)).toEqual(["STU-A", "STU-B"]);
    await expect(svc.saveLessonAttendance(t1, { sessionId: first.session_id, entries: [{ studentId: "STU-C", status: "present" }] }, MON_EVENING))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a cancelled lesson and a lesson that has not happened yet", async () => {
    const { principal, t1, svc, first, second } = c;
    const entries = [{ studentId: "STU-A", status: "present" }];
    await expect(svc.saveLessonAttendance(t1, { sessionId: second.session_id, entries }, MON_EVENING)).rejects.toThrow("chưa diễn ra");
    await svc.cancelSession(principal, second.session_id, "Tết");
    await expect(svc.saveLessonAttendance(principal, { sessionId: second.session_id, entries }, new Date("2027-01-12T02:00:00Z"))).rejects.toThrow("đã hủy");
    expect(first.status).toBe("scheduled");
  });

  it("lets only the class's teachers and admins mark it, and teachers only for 7 days", async () => {
    const { principal, t1, t2, svc, first } = c;
    const entries = [{ studentId: "STU-A", status: "present" }];
    await expect(svc.lessonSheet(t2, first.session_id)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.saveLessonAttendance(t2, { sessionId: first.session_id, entries }, MON_EVENING)).rejects.toBeInstanceOf(AuthorizationError);
    const lateNow = new Date("2027-01-20T02:00:00Z"); // 16 days after the lesson
    await expect(svc.saveLessonAttendance(t1, { sessionId: first.session_id, entries }, lateNow)).rejects.toBeInstanceOf(AuthorizationError);
    expect((await svc.saveLessonAttendance(principal, { sessionId: first.session_id, entries }, lateNow)).created).toBe(1);
  });
});

describe("lesson marks and the daily sheet", () => {
  it("never count as a whole-day mark", () => {
    const base = { student_id: "STU-A", class_id: "C1", date: "2027-01-04", note: "", marked_by: "STF-1" };
    const rows: StudentAttendance[] = [
      { ...base, id: "1", status: "present", updated_at: "2027-01-04T01:00:00Z" },
      { ...base, id: "2", status: "unexcused_absent", updated_at: "2027-01-04T12:00:00Z", session_id: "SES-1" },
    ];
    expect(latestPerStudentDate(rows).get("STU-A|2027-01-04")?.id).toBe("1");
    expect(latestPerStudentDate([rows[1]]).size).toBe(0);
  });

  it("leaves a kindergarten child's day sheet alone when they also have a lesson that day", async () => {
    const repos = makeRepos();
    const c = await centre(repos);
    const homeroom = await studentService(repos).saveClass(c.principal, null, { class_name: "Lá", assigned_teacher: c.t2.staff_id, default_tuition_fee: "0", default_meal_fee_per_day: "0" });
    await repos.students.update("STU-A", { class_id: homeroom.class_id });
    await c.svc.saveLessonAttendance(c.t1, { sessionId: c.first.session_id, entries: [{ studentId: "STU-A", status: "unexcused_absent" }] }, MON_EVENING);
    const daily = studentAttendanceService(repos);
    const sheet = await daily.sheet(c.t2, homeroom.class_id, "2027-01-04", MON_EVENING);
    expect(sheet.rows.map((r) => [r.student.student_id, r.status, r.saved])).toEqual([["STU-A", "present", false]]);
    expect(sheet.lastSaved).toBeNull();
    // Saving the day adds its own row next to the lesson's.
    const saved = await daily.save(c.t2, { classId: homeroom.class_id, date: "2027-01-04", entries: [{ studentId: "STU-A", status: "present" }] }, MON_EVENING);
    expect(saved.created).toBe(1);
    expect((await repos.studentAttendance.list()).filter((r) => r.student_id === "STU-A")).toHaveLength(2);
  });
});
