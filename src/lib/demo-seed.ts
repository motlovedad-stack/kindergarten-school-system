import "server-only";
import { getDriver, getRepos } from "./repositories";
import { MemoryDriver } from "./repositories/memory/memory-driver";
import { getAuthProvider } from "./auth";
import { authBackend, dataBackend } from "./config";
import { newId, ID_PREFIX } from "./domain/ids";
import { DEFAULT_SETTINGS, type Attendance, type Role, type Staff, type User } from "./domain/types";
import { addDays, vnDate, vnLocalToUtcIso, minutesBetween } from "./domain/time";
import { log } from "./logger";

/** Demo accounts for local development only (memory backend + local auth). */
export const DEMO_PASSWORD = "Demo12345";

let seeding: Promise<void> | null = null;

export function ensureDemoData(): Promise<void> {
  if (process.env.DEMO_SEED === "false") return Promise.resolve();
  try {
    if (dataBackend() !== "memory" || authBackend() !== "local") return Promise.resolve();
  } catch {
    return Promise.resolve(); // misconfiguration is reported where the backend is actually used
  }
  if (!seeding) seeding = seed().catch((e) => { seeding = null; throw e; });
  return seeding;
}

async function seed() {
  const driver = getDriver();
  if (!(driver instanceof MemoryDriver) || !driver.isEmpty()) return;
  const repos = getRepos();
  const auth = getAuthProvider();
  const ts = new Date().toISOString();
  const school = { lat: 10.7769, lng: 106.7009 };
  await repos.settings.save({ ...DEFAULT_SETTINGS, school_name: "Sunshine English Kindergarten", school_latitude: school.lat, school_longitude: school.lng, work_start_time: "07:30" });

  const people: [string, string, Role, string, number][] = [
    ["Tran Thi Mai", "principal", "principal", "Principal", 0],
    ["Le Van Hung", "admin", "admin", "Office Administrator", 0],
    ["Nguyen Thi Lan", "lan", "teacher", "English Teacher", 150000],
    ["Pham Minh Anh", "minhanh", "teacher", "English Teacher", 140000],
    ["Sarah Johnson", "sarah", "teacher", "Native English Teacher", 250000],
    ["Vo Thi Hoa", "hoa", "teacher", "Teaching Assistant", 90000],
  ];
  const staffList: Staff[] = [];
  for (const [name, username, role, title, rate] of people) {
    const email = `${username}@demo.school`;
    const authId = await auth.adminCreateUser(email, DEMO_PASSWORD);
    const staff: Staff = { staff_id: newId(ID_PREFIX.staff), full_name: name, email, username, phone: "0901 000 000", job_title: title, role, employment_status: "active", hourly_rate: rate, start_date: "2026-08-01", profile_picture_url: "", created_at: ts, updated_at: ts };
    const user: User = { user_id: newId(ID_PREFIX.user), auth_user_id: authId, email, username, role, staff_id: staff.staff_id, account_status: "active", must_change_password: false, created_at: ts, updated_at: ts, last_login_at: "" };
    await repos.staff.create(staff);
    await repos.users.create(user);
    staffList.push(staff);
  }

  const teachers = staffList.filter((s) => s.role === "teacher");
  const classNames = [["Sunflowers", "2-3"], ["Rainbows", "3-4"], ["Stars", "4-5"]];
  const classes = [];
  for (const [i, [n, age]] of classNames.entries()) {
    const c = { class_id: newId(ID_PREFIX.class), class_name: n, age_group: age, assigned_teacher: teachers[i % teachers.length].staff_id, status: "active" as const };
    await repos.classes.create(c);
    classes.push(c);
  }
  const first = ["An", "Bao", "Chi", "Dung", "Giang", "Hai", "Khanh", "Linh", "Minh", "Ngoc", "Phuc", "Quynh"];
  for (let i = 0; i < 12; i++) {
    await repos.students.create({
      student_id: newId(ID_PREFIX.student), full_name: `Nguyen ${first[i]}`, date_of_birth: `202${2 + (i % 3)}-0${1 + (i % 9)}-15`,
      gender: i % 2 ? "female" : "male", class_id: classes[i % 3].class_id, parent_name: `Parent of ${first[i]}`,
      parent_phone: "0912 345 678", parent_email: "", emergency_contact_name: "Grandparent", emergency_contact_phone: "0987 654 321",
      enrollment_date: "2026-08-15", status: "active", created_at: ts, updated_at: ts,
    });
  }

  // Two weeks of sample attendance for teachers (weekdays), with a few exceptions to review.
  const today = vnDate();
  for (let back = 14; back >= 1; back--) {
    const date = addDays(today, -back);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (const [ti, t] of teachers.entries()) {
      const inT = ti === 1 && back % 5 === 0 ? "07:52" : `07:${String(15 + ti * 4).padStart(2, "0")}`;
      const outT = `${11 + ti}:${back % 2 ? "30" : "05"}`;
      const clockIn = vnLocalToUtcIso(date, inT);
      const forgot = ti === 3 && back === 2;
      const clockOut = forgot ? "" : vnLocalToUtcIso(date, outT);
      const outside = ti === 2 && back % 4 === 0;
      const rec: Attendance = {
        attendance_id: newId(ID_PREFIX.attendance, new Date(clockIn).getTime()), staff_id: t.staff_id, attendance_date: date,
        clock_in_timestamp: clockIn, clock_in_latitude: school.lat + (outside ? 0.006 : 0.0003), clock_in_longitude: school.lng, clock_in_accuracy: outside ? 25 : 12,
        clock_in_distance: outside ? 667 : 33, clock_in_status: outside ? "outside_radius" : "verified",
        clock_out_timestamp: clockOut, clock_out_latitude: clockOut ? school.lat + 0.0002 : null, clock_out_longitude: clockOut ? school.lng : null,
        clock_out_accuracy: clockOut ? 10 : null, clock_out_distance: clockOut ? 22 : null, clock_out_status: clockOut ? "verified" : "",
        total_working_minutes: clockOut ? minutesBetween(clockIn, clockOut) : null,
        approval_status: clockOut && !outside ? "approved" : "pending", source: "self", client_request_id: "", clock_out_request_id: "",
        notes: outside ? "Clock-in: 667 m from school (allowed 200 m)" : "", created_at: clockIn, updated_at: clockOut || clockIn,
      };
      await repos.attendance.create(rec);
    }
  }
  log.info("demo.seeded", { staff: staffList.length });
}
