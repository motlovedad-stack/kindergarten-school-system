import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDriver } from "@/lib/repositories/memory/memory-driver";
import { createDirectory, singleSchoolDirectory, type Directory } from "@/lib/repositories/directory";
import { ownerService } from "@/lib/services/owner-service";
import { accountService } from "@/lib/services/account-service";
import { staffService } from "@/lib/services/staff-service";
import { SCHOOLS_TABLE, TABLES } from "@/lib/repositories/schema";
import type { Actor } from "@/lib/domain/types";
import { FakeAuth, makeRepos } from "./helpers";

const A = "SCH-1";

describe("multi-school phase 4: owner console, picker data, linking logins", () => {
  let driver: MemoryDriver;
  let dir: Directory;
  let auth: FakeAuth;
  let owner: Actor;
  const OWNER_EMAIL = "owner@school.test";
  const isOwner = (a: Actor) => a.email === OWNER_EMAIL;

  beforeEach(async () => {
    driver = new MemoryDriver();
    dir = createDirectory(driver, true);
    auth = new FakeAuth();
    const ts = new Date().toISOString();
    await dir.createSchool({ school_id: A, name: "English Kindergarten", code: "school-1", status: "active", created_at: ts, updated_at: ts });
    const authId = await auth.adminCreateUser(OWNER_EMAIL, "Welcome123");
    const r = dir.reposFor(A);
    await r.staff.create({ staff_id: "STF-OWN", full_name: "An", email: OWNER_EMAIL, username: "an", phone: "", job_title: "", role: "principal", employment_status: "active", hourly_rate: 0, start_date: "", profile_picture_url: "", created_at: ts, updated_at: ts });
    await r.users.create({ user_id: "USR-OWN", auth_user_id: authId, email: OWNER_EMAIL, username: "an", role: "principal", staff_id: "STF-OWN", account_status: "active", must_change_password: false, created_at: ts, updated_at: ts, last_login_at: "" });
    owner = { school_id: A, user_id: "USR-OWN", staff_id: "STF-OWN", role: "principal", email: OWNER_EMAIL, username: "an", full_name: "An" };
  });

  const newSchool = (o: Record<string, string> = {}) => ({
    name: "Sunflower School", code: "Sunflower", principal_name: "Lan Nguyen", principal_email: "lan@sunflower.test",
    principal_username: "lan", initial_password: "Welcome123", ...o,
  });

  it("only a platform owner can use the console", async () => {
    const svc = ownerService(dir, auth, isOwner);
    const principal = { ...owner, email: "someone@else.test" };
    await expect(svc.list(principal)).rejects.toThrow();
    await expect(svc.create(principal, newSchool())).rejects.toThrow();
    await expect(svc.setStatus(principal, A, "paused")).rejects.toThrow();
  });

  it("refuses to manage schools in single-school mode", async () => {
    const single = singleSchoolDirectory(makeRepos());
    await expect(ownerService(single, auth, isOwner).list(owner)).rejects.toThrow(/MULTI_SCHOOL/);
  });

  it("creates a school with its settings and first principal, who can sign in only to it", async () => {
    const svc = ownerService(dir, auth, isOwner);
    const { school, linked } = await svc.create(owner, newSchool());
    expect(linked).toBe(false);
    expect(school.code).toBe("sunflower");
    const r = dir.reposFor(school.school_id);
    expect((await r.settings.get()).school_name).toBe("Sunflower School");
    const [principal] = await r.users.list();
    expect(principal).toMatchObject({ role: "principal", email: "lan@sunflower.test", must_change_password: true });
    // Every new row carries the new school, and nothing leaked into School #1.
    for (const t of [TABLES.users, TABLES.staff, TABLES.settings, TABLES.adminAudit])
      for (const row of await driver.readAll(t)) if (row.email === "lan@sunflower.test" || row.setting_value === "Sunflower School") expect(row.school_id).toBe(school.school_id);
    expect((await dir.reposFor(A).users.list()).map((u) => u.email)).toEqual([OWNER_EMAIL]);

    const res = await accountService(dir.reposFor(A), auth, dir).login("lan@sunflower.test", "Welcome123");
    expect(res.ok && res.schoolId).toBe(school.school_id);
    expect(res.ok && res.mustChangePassword).toBe(true);

    const list = await svc.list(owner);
    expect(list.map((s) => [s.name, s.staff, s.principals])).toEqual([["English Kindergarten", 1, ["An"]], ["Sunflower School", 1, ["Lan Nguyen"]]]);
  });

  it("refuses a duplicate school code and a missing temporary password for a new login", async () => {
    const svc = ownerService(dir, auth, isOwner);
    await expect(svc.create(owner, newSchool({ code: "SCHOOL-1" }))).rejects.toThrow(/đã được dùng/);
    await expect(svc.create(owner, newSchool({ initial_password: "" }))).rejects.toThrow(/mật khẩu tạm/);
    expect(await driver.readAll(SCHOOLS_TABLE)).toHaveLength(1);
  });

  it("adds an existing login to the new school: same password, and the person then has two schools", async () => {
    const svc = ownerService(dir, auth, isOwner);
    const { school, linked } = await svc.create(owner, newSchool({ principal_email: OWNER_EMAIL, principal_username: "an.dinh", initial_password: "" }));
    expect(linked).toBe(true);
    expect(auth.accounts.size).toBe(1); // no second login was made
    const [u] = await dir.reposFor(school.school_id).users.list();
    expect(u.must_change_password).toBe(false);
    const acc = accountService(dir.reposFor(A), auth, dir);
    const res = await acc.login(OWNER_EMAIL, "Welcome123");
    expect(res.ok && res.schoolCount).toBe(2);
  });

  it("pausing a school blocks sign-in there and reopening restores it; you can't pause your current school", async () => {
    const svc = ownerService(dir, auth, isOwner);
    const { school } = await svc.create(owner, newSchool());
    await expect(svc.setStatus(owner, A, "paused")).rejects.toThrow(/đang làm việc/);
    await svc.setStatus(owner, school.school_id, "paused");
    const acc = accountService(dir.reposFor(A), auth, dir);
    expect((await acc.login("lan@sunflower.test", "Welcome123")).ok).toBe(false);
    await svc.setStatus(owner, school.school_id, "active");
    expect((await acc.login("lan@sunflower.test", "Welcome123")).ok).toBe(true);
    const audit = await dir.reposFor(school.school_id).adminAudit.list();
    expect(audit.map((e) => e.action)).toEqual(["create", "pause", "resume"]);
  });

  it("a person in two schools still signs in when one of them is paused", async () => {
    const svc = ownerService(dir, auth, isOwner);
    const { school } = await svc.create(owner, newSchool({ principal_email: OWNER_EMAIL, principal_username: "an.dinh", initial_password: "" }));
    const other = { ...owner, school_id: school.school_id };
    await svc.setStatus(other, A, "paused");
    const res = await accountService(dir.reposFor(A), auth, dir).login(OWNER_EMAIL, "Welcome123", "", A);
    expect(res.ok && res.schoolId).toBe(school.school_id);
    expect(res.ok && res.schoolCount).toBe(1);
  });

  it("a school admin adding someone who already works at another school links their login instead of making a new one", async () => {
    const { school } = await ownerService(dir, auth, isOwner).create(owner, newSchool());
    const principalB: Actor = { school_id: school.school_id, user_id: (await dir.reposFor(school.school_id).users.list())[0].user_id, staff_id: "x", role: "principal", email: "lan@sunflower.test", username: "lan", full_name: "Lan" };
    const svc = staffService(dir.reposFor(school.school_id), auth, dir);
    const staff = await svc.create(principalB, { full_name: "An", email: OWNER_EMAIL, username: "an.dinh", phone: "", job_title: "", role: "teacher", hourly_rate: "0", start_date: "", initial_password: "" });
    expect(staff.linkedExistingLogin).toBe(true);
    expect(auth.accounts.size).toBe(2); // owner + Lan, nothing new
    const user = (await dir.reposFor(school.school_id).users.list()).find((u) => u.email === OWNER_EMAIL)!;
    expect(user.must_change_password).toBe(false);
    // A brand-new person still needs a temporary password.
    await expect(svc.create(principalB, { full_name: "New Person", email: "new@x.test", username: "newp", phone: "", job_title: "", role: "teacher", hourly_rate: "0", start_date: "", initial_password: "" })).rejects.toThrow(/mật khẩu tạm/);
  });

  it("turning the switch off again hides every other school: only School #1 is seen and can sign in", async () => {
    const { school } = await ownerService(dir, auth, isOwner).create(owner, newSchool());
    await dir.reposFor(school.school_id).students.create({ student_id: "STU-B", full_name: "Kid B", date_of_birth: "", gender: "", class_id: "", parent_name: "", parent_phone: "", parent_email: "", emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null, status: "active", created_at: "", updated_at: "" });
    const off = createDirectory(driver, false);
    const repos = off.reposFor("anything");
    expect(await repos.students.list()).toEqual([]);
    expect((await repos.users.list()).map((u) => u.email)).toEqual([OWNER_EMAIL]);
    expect((await off.memberships(() => true)).map((m) => m.user.email)).toEqual([OWNER_EMAIL]);
    expect((await accountService(repos, auth, off).login("lan@sunflower.test", "Welcome123")).ok).toBe(false);
    expect((await accountService(repos, auth, off).login(OWNER_EMAIL, "Welcome123")).ok).toBe(true);
  });
});
