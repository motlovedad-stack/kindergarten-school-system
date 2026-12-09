import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDriver } from "@/lib/repositories/memory/memory-driver";
import { createDirectory, type Directory } from "@/lib/repositories/directory";
import { ScopedDriver, DEFAULT_SCHOOL_ID } from "@/lib/repositories/scoped-driver";
import { SupabaseDriver } from "@/lib/repositories/supabase/supabase-driver";
import { TABLES } from "@/lib/repositories/schema";
import { NotFoundError } from "@/lib/repositories/driver";
import { studentService } from "@/lib/services/student-service";
import { staffService } from "@/lib/services/staff-service";
import { accountService } from "@/lib/services/account-service";
import { attendanceService } from "@/lib/services/attendance-service";
import { billingService } from "@/lib/services/billing-service";
import { settingsService } from "@/lib/services/settings-service";
import { DEFAULT_SETTINGS, type Actor, type Student } from "@/lib/domain/types";
import { addStaff, FakeAuth } from "./helpers";

const A = "SCH-1";
const B = "SCH-2";

const student = (id: string, name: string, o: Partial<Student> = {}): Student => ({
  student_id: id, full_name: name, date_of_birth: "", gender: "", class_id: "", parent_name: "", parent_phone: "",
  parent_email: "", emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null,
  status: "active", created_at: "", updated_at: "", ...o,
});

describe("multi-school: the scoped data layer", () => {
  let driver: MemoryDriver;
  beforeEach(() => {
    driver = new MemoryDriver();
  });

  it("stamps new rows with the school and only reads that school's rows", async () => {
    const a = new ScopedDriver(driver, A);
    const b = new ScopedDriver(driver, B);
    await a.append(TABLES.students, [{ student_id: "STU-A", full_name: "Kid A" }]);
    await b.append(TABLES.students, [{ student_id: "STU-B", full_name: "Kid B" }]);
    expect((await driver.readAll(TABLES.students)).map((r) => [r.student_id, r.school_id])).toEqual([["STU-A", A], ["STU-B", B]]);
    expect((await a.readAll(TABLES.students)).map((r) => r.student_id)).toEqual(["STU-A"]);
    expect((await b.readAll(TABLES.students)).map((r) => r.student_id)).toEqual(["STU-B"]);
  });

  it("refuses to update another school's row and never moves a row to another school", async () => {
    const a = new ScopedDriver(driver, A);
    const b = new ScopedDriver(driver, B);
    await b.append(TABLES.students, [{ student_id: "STU-B", full_name: "Kid B" }]);
    await expect(a.updateById(TABLES.students, "STU-B", { student_id: "STU-B", full_name: "Hacked" })).rejects.toBeInstanceOf(NotFoundError);
    await b.updateById(TABLES.students, "STU-B", { student_id: "STU-B", full_name: "Renamed", school_id: A });
    const [row] = await driver.readAll(TABLES.students);
    expect(row.full_name).toBe("Renamed");
    expect(row.school_id).toBe(B);
  });

  it("treats rows saved before multi-school support (no school) as School #1", async () => {
    await driver.append(TABLES.students, [{ student_id: "STU-OLD", full_name: "Old" }]);
    expect((await new ScopedDriver(driver, DEFAULT_SCHOOL_ID).readAll(TABLES.students)).length).toBe(1);
    expect((await new ScopedDriver(driver, B).readAll(TABLES.students)).length).toBe(0);
  });

  it("is a no-op wrapper when the switch is off", async () => {
    const dir = createDirectory(driver, false);
    expect(dir.reposFor(A)).toBe(dir.reposFor(B));
  });
});

describe("multi-school: services never cross schools", () => {
  let driver: MemoryDriver;
  let dir: Directory;
  let auth: FakeAuth;
  let adminA: Actor;
  let adminB: Actor;
  beforeEach(async () => {
    driver = new MemoryDriver();
    dir = createDirectory(driver, true);
    auth = new FakeAuth();
    adminA = await addStaff(dir.reposFor(A), "principal");
    adminB = { ...(await addStaff(dir.reposFor(B), "principal")), school_id: B };
  });

  it("students: lists, lookups and edits stay inside the school", async () => {
    await dir.reposFor(A).students.create(student("STU-A", "Kid A"));
    await dir.reposFor(B).students.create(student("STU-B", "Kid B"));
    const svcA = studentService(dir.reposFor(A));
    expect((await svcA.list(adminA)).map((s) => s.student_id)).toEqual(["STU-A"]);
    await expect(svcA.get(adminA, "STU-B")).rejects.toThrow();
    await expect(svcA.update(adminA, "STU-B", { full_name: "Hacked", status: "active" })).rejects.toThrow();
    expect((await dir.reposFor(B).students.findById("STU-B"))?.full_name).toBe("Kid B");
  });

  it("staff: each school only sees its own staff, and usernames can repeat across schools", async () => {
    const input = { full_name: "Lan", email: "", username: "lan", phone: "", job_title: "Teacher", role: "teacher", hourly_rate: "0", start_date: "", initial_password: "Welcome123" };
    await staffService(dir.reposFor(A), auth).create(adminA, input);
    await staffService(dir.reposFor(B), auth).create(adminB, { ...input, email: "lan.b@school.test" });
    const listA = await staffService(dir.reposFor(A), auth).list(adminA);
    expect(listA.map((s) => s.staff_id)).not.toContain(adminB.staff_id);
    expect(listA.filter((s) => s.username === "lan")).toHaveLength(1);
    await expect(staffService(dir.reposFor(A), auth).get(adminA, adminB.staff_id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("settings, attendance and invoices are separate per school", async () => {
    await settingsService(dir.reposFor(A)).update(adminA, { ...DEFAULT_SETTINGS, school_name: "Sunflower" }, "");
    await settingsService(dir.reposFor(B)).update(adminB, { ...DEFAULT_SETTINGS, school_name: "Rainbow" }, "");
    expect((await settingsService(dir.reposFor(A)).get(adminA)).school_name).toBe("Sunflower");
    expect((await settingsService(dir.reposFor(B)).get(adminB)).school_name).toBe("Rainbow");

    const now = new Date("2026-12-09T01:00:00Z");
    await attendanceService(dir.reposFor(B)).clockIn(adminB, { reading: { latitude: null, longitude: null, accuracy: null, positionTimestamp: null, error: "permission_denied" }, clientRequestId: "r1" }, now);
    expect(await attendanceService(dir.reposFor(A)).list(adminA, {}, now)).toHaveLength(0);
    expect(await attendanceService(dir.reposFor(B)).list(adminB, {}, now)).toHaveLength(1);

    await dir.reposFor(B).classes.create({ class_id: "CLS-B", class_name: "B1", age_group: "", assigned_teacher: "", status: "active", default_tuition_fee: 3000000, default_meal_fee_per_day: 0 });
    await dir.reposFor(B).students.create(student("STU-B", "Kid B", { class_id: "CLS-B" }));
    await dir.reposFor(A).students.create(student("STU-A", "Kid A"));
    await billingService(dir.reposFor(B)).generate(adminB, "2026-12", now);
    const listA = await billingService(dir.reposFor(A)).list(adminA, { month: "2026-12" });
    expect(listA.items).toHaveLength(0);
    expect(listA.classes).toHaveLength(0);
    expect((await dir.reposFor(B).invoices.list()).length).toBe(1);
    expect((await dir.reposFor(A).adminAudit.list()).some((e) => e.entity_type === "invoice")).toBe(false);
  });
});

describe("multi-school: signing in", () => {
  let dir: Directory;
  let auth: FakeAuth;
  beforeEach(() => {
    dir = createDirectory(new MemoryDriver(), true);
    auth = new FakeAuth();
  });

  async function account(school: string, username: string, email: string) {
    const authId = await auth.adminCreateUser(email, "Welcome123").catch(() => [...auth.accounts].find(([, a]) => a.email === email)![0]);
    const r = dir.reposFor(school);
    const staffId = `STF-${school}-${username}`;
    await r.staff.create({ staff_id: staffId, full_name: username, email, username, phone: "", job_title: "", role: "teacher", employment_status: "active", hourly_rate: 0, start_date: "", profile_picture_url: "", created_at: "", updated_at: "" });
    await r.users.create({ user_id: `USR-${school}-${username}`, auth_user_id: authId, email, username, role: "teacher", staff_id: staffId, account_status: "active", must_change_password: false, created_at: "", updated_at: "", last_login_at: "" });
  }

  it("signs a person into their own school", async () => {
    await account(A, "lan", "lan.a@school.test");
    await account(B, "minh", "minh.b@school.test");
    const acc = accountService(dir.reposFor(A), auth, dir);
    const res = await acc.login("minh", "Welcome123");
    expect(res.ok && res.schoolId).toBe(B);
  });

  it("asks for the e-mail when two schools have different people with the same username", async () => {
    await account(A, "lan", "lan.a@school.test");
    await account(B, "lan", "lan.b@school.test");
    const acc = accountService(dir.reposFor(A), auth, dir);
    const res = await acc.login("lan", "Welcome123");
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/nhiều trường/);
    const byEmail = await acc.login("lan.b@school.test", "Welcome123");
    expect(byEmail.ok && byEmail.schoolId).toBe(B);
  });

  it("a person in two schools gets the school they used last, else the first", async () => {
    await account(A, "owner", "owner@school.test");
    await account(B, "owner", "owner@school.test");
    const acc = accountService(dir.reposFor(A), auth, dir);
    const first = await acc.login("owner@school.test", "Welcome123");
    expect(first.ok && first.schoolId).toBe(A);
    const preferred = await acc.login("owner@school.test", "Welcome123", "", B);
    expect(preferred.ok && preferred.schoolId).toBe(B);
    // A remembered school the person does not belong to is ignored.
    const bogus = await acc.login("owner@school.test", "Welcome123", "", "SCH-404");
    expect(bogus.ok && bogus.schoolId).toBe(A);
  });

  it("one school's admin cannot reset the password, change the e-mail or block the login of someone shared with another school", async () => {
    await account(A, "owner", "owner@school.test");
    await account(B, "owner", "owner@school.test");
    const adminB = { ...(await addStaff(dir.reposFor(B), "principal")), school_id: B };
    const svc = staffService(dir.reposFor(B), auth, dir);
    await expect(svc.adminResetPassword(adminB, "STF-SCH-2-owner", "Takeover123")).rejects.toThrow(/trường khác/);
    await expect(svc.update(adminB, "STF-SCH-2-owner", { full_name: "owner", email: "evil@x.test", username: "owner", phone: "", job_title: "", role: "teacher", hourly_rate: "0", start_date: "" }, "")).rejects.toThrow(/trường khác/);
    await svc.setActive(adminB, "STF-SCH-2-owner", false, "left");
    const res = await accountService(dir.reposFor(A), auth, dir).login("owner@school.test", "Welcome123", "", B);
    expect(res.ok && res.schoolId).toBe(A); // still works at School A
  });

  it("a deactivated account in one school does not block the other school", async () => {
    await account(A, "owner", "owner@school.test");
    await account(B, "owner", "owner@school.test");
    await dir.reposFor(A).staff.update("STF-SCH-1-owner", { employment_status: "inactive" });
    const res = await accountService(dir.reposFor(A), auth, dir).login("owner@school.test", "Welcome123", "", A);
    expect(res.ok && res.schoolId).toBe(B);
  });
});

describe("multi-school: Supabase driver filters in the database", () => {
  type Call = { table: string; op: string; filters: [string, unknown][] };
  function fakeClient(rows: Record<string, unknown>[]) {
    const calls: Call[] = [];
    const client = {
      from(table: string) {
        const call: Call = { table, op: "", filters: [] };
        calls.push(call);
        const q = {
          select() { if (!call.op) call.op = "select"; return q; },
          update() { call.op = "update"; return q; },
          insert(r: unknown) { call.op = "insert"; call.filters.push(["rows", r]); return Promise.resolve({ error: null }); },
          eq(col: string, v: unknown) { call.filters.push([col, v]); return q; },
          order() { return q; },
          range() {
            const want = call.filters.find(([c]) => c === "school_id")?.[1];
            return Promise.resolve({ data: rows.filter((r) => !want || r.school_id === want), error: null });
          },
          then(res: (v: unknown) => unknown) {
            return Promise.resolve({ data: [{ id: 1 }], error: null }).then(res);
          },
        };
        return q;
      },
    };
    return { client, calls };
  }

  it("asks the database for one school's rows and caches each school separately", async () => {
    const { client, calls } = fakeClient([{ student_id: "STU-A", school_id: A }, { student_id: "STU-B", school_id: B }]);
    const d = new SupabaseDriver({ url: "x", serviceRoleKey: "x", cacheTtlMs: 60_000 }, client as never);
    const a = await new ScopedDriver(d, A).readAll(TABLES.students);
    const b = await new ScopedDriver(d, B).readAll(TABLES.students);
    expect(a.map((r) => r.student_id)).toEqual(["STU-A"]);
    expect(b.map((r) => r.student_id)).toEqual(["STU-B"]);
    expect(calls.filter((c) => c.op === "select").map((c) => c.filters)).toEqual([[["school_id", A]], [["school_id", B]]]);
  });

  it("sends school_id on insert and limits updates to the school", async () => {
    const { client, calls } = fakeClient([{ student_id: "STU-A", school_id: A }]);
    const d = new SupabaseDriver({ url: "x", serviceRoleKey: "x" }, client as never);
    const scoped = new ScopedDriver(d, A);
    await scoped.append(TABLES.students, [{ student_id: "STU-N" }]);
    const insert = calls.find((c) => c.op === "insert")!;
    expect((insert.filters[0][1] as Record<string, unknown>[])[0].school_id).toBe(A);
    await scoped.updateById(TABLES.students, "STU-A", { student_id: "STU-A", full_name: "x" });
    const update = calls.find((c) => c.op === "update")!;
    expect(update.filters).toContainEqual(["school_id", A]);
  });

  it("without a school (switch off) sends no school_id, so the database default applies", async () => {
    const { client, calls } = fakeClient([]);
    const d = new SupabaseDriver({ url: "x", serviceRoleKey: "x" }, client as never);
    await d.append(TABLES.students, [{ student_id: "STU-N" }]);
    const insert = calls.find((c) => c.op === "insert")!;
    expect("school_id" in (insert.filters[0][1] as Record<string, unknown>[])[0]).toBe(false);
  });
});
