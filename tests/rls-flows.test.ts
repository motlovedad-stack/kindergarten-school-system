/**
 * Runs the app's real flows through the database rules (Phase 3) on a local Postgres.
 * Skipped unless RLS_TEST_PG points at a local server, e.g.
 *   RLS_TEST_PG=postgres://postgres@/postgres?host=/tmp/pg&port=5433 npx vitest run tests/rls-flows.test.ts
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { PgDriver } from "./pg-driver";
import { FakeAuth } from "./helpers";
import { createRepositories } from "@/lib/repositories/table-repos";
import { ScopedDriver } from "@/lib/repositories/scoped-driver";
import { createDirectory, type Directory } from "@/lib/repositories/directory";
import { staffService } from "@/lib/services/staff-service";
import { studentService } from "@/lib/services/student-service";
import { settingsService } from "@/lib/services/settings-service";
import { attendanceService } from "@/lib/services/attendance-service";
import { studentAttendanceService } from "@/lib/services/student-attendance-service";
import { billingService } from "@/lib/services/billing-service";
import { payrollService } from "@/lib/services/payroll-service";
import { accountService } from "@/lib/services/account-service";
import { DEFAULT_SETTINGS, type Actor, type Role } from "@/lib/domain/types";
import { schoolDate } from "@/lib/domain/time";

const URL = process.env.RLS_TEST_PG;
const DB = "rls_flows_test";
const ROOT = path.resolve(import.meta.dirname, "..");

/** Auth ids must be UUIDs for auth.uid(). */
class UuidAuth extends FakeAuth {
  override async adminCreateUser(email: string, password: string) {
    if ([...this.accounts.values()].some((a) => a.email === email)) throw new Error("User already registered");
    const id = randomUUID();
    this.accounts.set(id, { email, password, disabled: false });
    return id;
  }
}

describe.skipIf(!URL)("database rules with the app's real flows", () => {
  let admin: Pool;
  let pool: Pool;
  let dir: Directory; // server-key directory (sign-in look-ups), like production
  const auth = new UuidAuth();
  /** The repositories a signed-in person's requests get with DATA_AS_USER=true. */
  const asUser = (a: Actor & { auth_user_id: string }) => createRepositories(new ScopedDriver(new PgDriver(pool, a.auth_user_id), a.school_id));
  const people: Record<string, Actor & { auth_user_id: string }> = {};

  beforeAll(async () => {
    const u = new globalThis.URL(URL!.replace(/^postgres:/, "http:"));
    const env = { ...process.env, PGHOST: u.searchParams.get("host") ?? u.hostname, PGPORT: u.searchParams.get("port") ?? (u.port || "5432"), PGUSER: u.username || "postgres", PGOPTIONS: "-c client_min_messages=warning" };
    execFileSync("dropdb", ["--if-exists", DB], { env });
    execFileSync("createdb", [DB], { env });
    for (const f of ["supabase/tests/local-supabase-stub.sql", "supabase/migrations/20261208000000_app_tables.sql", "supabase/migrations/20261209000000_schools.sql", "supabase/migrations/20261210000000_school_rls.sql", "supabase/migrations/20261212000000_courses.sql"])
      execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", path.join(ROOT, f)], { env });
    execFileSync("psql", ["-X", "-q", "-d", DB, "-c", "insert into public.schools (school_id, name, code) values ('SCH-2','Second','second')"], { env });
    const conn = { host: env.PGHOST, port: Number(env.PGPORT), user: env.PGUSER, database: DB };
    admin = new Pool(conn);
    pool = new Pool(conn);
    dir = createDirectory(new PgDriver(admin), true);

    // Bootstrap one principal per school with the server key (as scripts/create-principal does).
    for (const [key, school] of [["p1", "SCH-1"], ["p2", "SCH-2"]] as const) {
      const authId = await auth.adminCreateUser(`${key}@school.test`, "Welcome123");
      const r = dir.reposFor(school);
      await r.staff.create({ staff_id: `STF-${key}`, full_name: key, email: `${key}@school.test`, username: key, phone: "", job_title: "", role: "principal", employment_status: "active", hourly_rate: 0, start_date: "", profile_picture_url: "", created_at: "", updated_at: "" });
      await r.users.create({ user_id: `USR-${key}`, auth_user_id: authId, email: `${key}@school.test`, username: key, role: "principal", staff_id: `STF-${key}`, account_status: "active", must_change_password: false, created_at: "", updated_at: "", last_login_at: "" });
      people[key] = { school_id: school, user_id: `USR-${key}`, staff_id: `STF-${key}`, role: "principal", email: `${key}@school.test`, username: key, full_name: key, auth_user_id: authId };
    }
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.end();
  });

  async function addPerson(by: string, key: string, role: Role) {
    const p = people[by];
    const s = await staffService(asUser(p), auth, dir).create(p, { full_name: key, email: `${key}@school.test`, username: `user.${key}`, phone: "", job_title: "", role, hourly_rate: "100000", start_date: "", initial_password: "Welcome123" });
    const u = (await dir.memberships((x) => x.staff_id === s.staff_id))[0];
    people[key] = { school_id: p.school_id, user_id: u.user.user_id, staff_id: s.staff_id, role, email: u.user.email, username: u.user.username, full_name: key, auth_user_id: u.user.auth_user_id };
  }

  it("a principal sets up their school through their own login", async () => {
    const p1 = people.p1;
    await addPerson("p1", "t1", "teacher");
    await addPerson("p1", "ad1", "admin");
    await settingsService(asUser(p1)).update(p1, { ...DEFAULT_SETTINGS, school_name: "One", school_latitude: 10.7769, school_longitude: 106.7009 }, "");
    const cls = await studentService(asUser(p1)).saveClass(p1, null, { class_name: "A1", age_group: "", assigned_teacher: people.t1.staff_id, status: "active", default_tuition_fee: "3000000", default_meal_fee_per_day: "0" });
    await studentService(asUser(p1)).create(p1, { full_name: "Kid One", class_id: (cls as { class_id: string }).class_id, gender: "", custom_tuition_fee: "" });
    expect((await studentService(asUser(p1)).list(p1)).length).toBe(1);
  });

  it("an admin cannot create a principal, even through the database", async () => {
    await expect(addPerson("ad1", "evil", "principal")).rejects.toThrow();
  });

  it("a teacher clocks in and out, takes class attendance and changes their password", async () => {
    const t1 = people.t1;
    const repos = asUser(t1);
    const svc = attendanceService(repos);
    const at = { latitude: 10.7771, longitude: 106.7009, accuracy: 10, positionTimestamp: Date.now() };
    await svc.clockIn(t1, { reading: at, clientRequestId: randomUUID() });
    await new Promise((r) => setTimeout(r, 50));
    const out = await svc.clockOut(t1, { reading: { ...at, positionTimestamp: Date.now() }, clientRequestId: randomUUID() });
    expect(out.record.clock_out_timestamp).not.toBe("");
    expect((await svc.myDashboard(t1)).records.length).toBe(1);

    const sa = studentAttendanceService(repos);
    const sheet = await sa.sheet(t1, undefined, undefined);
    expect(sheet.rows.length).toBe(1);
    const res = await sa.save(t1, { classId: sheet.cls!.class_id, date: schoolDate(new Date()), entries: [{ studentId: sheet.rows[0].student.student_id, status: "excused_absent", note: "sick" }] });
    expect(res.created).toBe(1);

    await accountService(repos, auth, dir).changePassword(t1, "Welcome123", "NewPass123", "NewPass123");
    expect((await dir.reposFor("SCH-1").users.findById(t1.user_id))?.must_change_password).toBe(false);
  });

  it("a teacher's login cannot read invoices, payroll, other staff or audit logs", async () => {
    const r = asUser(people.t1);
    expect(await r.invoices.list()).toEqual([]);
    expect(await r.payroll.list()).toEqual([]);
    expect((await r.staff.list()).map((s) => s.staff_id)).toEqual([people.t1.staff_id]);
    expect(await r.adminAudit.list()).toEqual([]);
  });

  it("the principal reviews attendance, bills the month and runs payroll", async () => {
    const p1 = people.p1;
    const repos = asUser(p1);
    const list = await attendanceService(repos).list(p1, {});
    expect(list.length).toBeGreaterThan(0);
    const rec = (await repos.attendance.list()).find((a) => a.staff_id === people.t1.staff_id)!;
    if (rec.approval_status === "pending") await attendanceService(repos).review(p1, rec.attendance_id, "approve", "");
    const month = schoolDate(new Date()).slice(0, 7);
    const gen = await billingService(repos).generate(p1, month);
    expect(gen.created).toBe(1);
    const today = schoolDate(new Date());
    const rows = await payrollService(repos).generate(p1, `${month}-01`, today);
    expect(rows.length).toBeGreaterThan(0);
    expect((await repos.adminAudit.list()).length).toBeGreaterThan(0);
  });

  it("the other school's principal sees none of it, and cannot change it", async () => {
    const p2 = people.p2;
    const r = asUser(p2);
    expect(await r.students.list()).toEqual([]);
    expect(await r.invoices.list()).toEqual([]);
    expect((await r.staff.list()).map((s) => s.staff_id)).toEqual([p2.staff_id]);
    // Even a hand-made write aimed at school 1 is refused by the database.
    const raw = new PgDriver(pool, p2.auth_user_id);
    const student = (await dir.reposFor("SCH-1").students.list())[0];
    await expect(raw.updateById({ name: "Students", idColumn: "student_id", columns: { full_name: "string" } }, student.student_id, { full_name: "Hacked" })).rejects.toBeInstanceOf(Error);
    await expect(raw.append({ name: "Students", idColumn: "student_id", columns: { student_id: "string" } }, [{ student_id: "STU-X", school_id: "SCH-1" }])).rejects.toThrow();
    expect((await dir.reposFor("SCH-1").students.findById(student.student_id))?.full_name).toBe("Kid One");
  });
});
