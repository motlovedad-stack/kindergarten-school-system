import "server-only";
import { getDriver, getRepos } from "./repositories";
import { MemoryDriver } from "./repositories/memory/memory-driver";
import { getAuthProvider } from "./auth";
import { authBackend, dataBackend } from "./config";
import { newId, ID_PREFIX } from "./domain/ids";
import { DEFAULT_SETTINGS, type Attendance, type Role, type Staff, type User } from "./domain/types";
import { addDays, schoolDate, schoolLocalToUtcIso, minutesBetween } from "./domain/time";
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
  await repos.settings.save({ ...DEFAULT_SETTINGS, school_name: "Trường Mầm non Sunshine", school_latitude: school.lat, school_longitude: school.lng, work_start_time: "07:30", bank_bin: "970436", bank_account_no: "0123456789", bank_account_name: "TRUONG MAM NON SUNSHINE" });

  const people: [string, string, Role, string, number][] = [
    ["Trần Thị Mai", "principal", "principal", "Hiệu trưởng", 0],
    ["Lê Văn Hùng", "admin", "admin", "Quản trị văn phòng", 0],
    ["Nguyễn Thị Lan", "lan", "teacher", "Giáo viên tiếng Anh", 150000],
    ["Phạm Minh Anh", "minhanh", "teacher", "Giáo viên tiếng Anh", 140000],
    ["Sarah Johnson", "sarah", "teacher", "Giáo viên bản ngữ", 250000],
    ["Võ Thị Hoa", "hoa", "teacher", "Trợ giảng", 90000],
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
  const classDefs: [string, string, number, number][] = [
    ["Mầm (Sunflowers)", "3-4 tuổi", 3500000, 35000],
    ["Chồi (Rainbows)", "4-5 tuổi", 3800000, 35000],
    ["Lá (Stars)", "5-6 tuổi", 4000000, 40000],
  ];
  const classes = [];
  for (const [i, [n, age, fee, meal]] of classDefs.entries()) {
    const c = { class_id: newId(ID_PREFIX.class), class_name: n, age_group: age, assigned_teacher: teachers[i % teachers.length].staff_id, status: "active" as const, default_tuition_fee: fee, default_meal_fee_per_day: meal };
    await repos.classes.create(c);
    classes.push(c);
  }
  const ho = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Hồ"];
  const dem = ["Minh", "Gia", "Bảo", "Ngọc", "Thảo", "Anh", "Khánh", "Hải"];
  const ten = ["An", "Bình", "Chi", "Dũng", "Giang", "Hà", "Khôi", "Linh", "Mai", "Nam", "Phúc", "Quân", "Sơn", "Tâm", "Uyên", "Vy", "Yến", "Long", "Trâm", "Đức", "Hân", "Kiên", "Nhi", "Phong", "Thư"];
  const students = [];
  for (let i = 0; i < 60; i++) {
    const cls = classes[i < 25 ? 0 : i < 45 ? 1 : 2];
    const name = `${ho[i % ho.length]} ${dem[i % dem.length]} ${ten[i % ten.length]}`;
    const st = {
      student_id: newId(ID_PREFIX.student), full_name: name, date_of_birth: `202${1 + (i % 3)}-${String(1 + (i % 12)).padStart(2, "0")}-15`,
      gender: (i % 2 ? "female" : "male") as "female" | "male", class_id: cls.class_id, parent_name: `PH bé ${ten[i % ten.length]}`,
      parent_phone: `09${String(10000000 + i * 1234567).slice(0, 8)}`, parent_email: "", emergency_contact_name: "Ông/bà", emergency_contact_phone: "0987 654 321",
      enrollment_date: "2026-08-15", custom_tuition_fee: i === 3 ? 3000000 : null, status: (i === 59 ? "paused" : "active") as "paused" | "active", created_at: ts, updated_at: ts,
    };
    await repos.students.create(st);
    students.push(st);
  }

  // Student attendance for the previous month (weekdays) with some absences.
  const today0 = schoolDate();
  const att = [];
  for (let back = 1; back <= 40; back++) {
    const date = addDays(today0, -back);
    if (date >= today0) continue;
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (const [i, st] of students.entries()) {
      if (st.status !== "active") continue;
      const status = (i + back) % 23 === 0 ? "excused_absent" : (i + back) % 41 === 0 ? "unexcused_absent" : "present";
      const cls = classes.find((c) => c.class_id === st.class_id)!;
      att.push({ id: newId("SAT"), student_id: st.student_id, class_id: st.class_id, date, status: status as "present" | "excused_absent" | "unexcused_absent", note: status === "excused_absent" ? "Bé ốm, mẹ báo" : "", marked_by: cls.assigned_teacher, updated_at: `${date}T01:30:00.000Z` });
    }
  }
  await repos.studentAttendance.createMany(att);

  // Two weeks of sample attendance for teachers (weekdays), with a few exceptions to review.
  const today = schoolDate();
  for (let back = 14; back >= 1; back--) {
    const date = addDays(today, -back);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (const [ti, t] of teachers.entries()) {
      const inT = ti === 1 && back % 5 === 0 ? "07:52" : `07:${String(15 + ti * 4).padStart(2, "0")}`;
      const outT = `${11 + ti}:${back % 2 ? "30" : "05"}`;
      const clockIn = schoolLocalToUtcIso(date, inT);
      const forgot = ti === 3 && back === 2;
      const clockOut = forgot ? "" : schoolLocalToUtcIso(date, outT);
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
