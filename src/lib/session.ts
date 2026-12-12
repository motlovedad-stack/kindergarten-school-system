import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { DEFAULT_SCHOOL_ID, getDirectory } from "./repositories";
import { dataAsUser, isPlatformOwnerEmail } from "./config";
import { createRepositories } from "./repositories/table-repos";
import { ScopedDriver } from "./repositories/scoped-driver";
import { SupabaseDriver } from "./repositories/supabase/supabase-driver";
import { supabaseServerClient } from "./auth/supabase/supabase-provider";
import type { Repositories } from "./repositories/types";
import { getAuthProvider } from "./auth";
import { sessionMaxAgeSeconds } from "./config";
import type { Actor } from "./domain/types";
import type { SchoolLocale } from "./domain/locale";
import { can, type Permission } from "./domain/permissions";
import { AppError, AuthorizationError, ValidationError } from "./errors";
import { NotFoundError, StorageUnavailableError } from "./repositories/driver";
import { attendanceService } from "./services/attendance-service";
import { staffService } from "./services/staff-service";
import { accountService } from "./services/account-service";
import { studentService } from "./services/student-service";
import { payrollService } from "./services/payroll-service";
import { settingsService } from "./services/settings-service";
import { studentAttendanceService } from "./services/student-attendance-service";
import { billingService } from "./services/billing-service";
import { courseService } from "./services/course-service";
import { ownerService } from "./services/owner-service";
import { log, errorInfo } from "./logger";
import { ensureDemoData } from "./demo-seed";
import { getLang } from "./i18n/server";
import { makeT } from "./i18n/core";

/** A school the signed-in person can work in (for the picker and the menu). */
export interface SchoolChoice {
  school_id: string;
  name: string;
}

export type SessionState =
  | { status: "anonymous" }
  | { status: "expired" }
  | { status: "ok"; actor: Actor; mustChangePassword: boolean; schools: SchoolChoice[] };

/** Remembers which school this device last worked in (only matters for people in several schools). */
export const SCHOOL_COOKIE = "sms_school";

export async function rememberSchool(schoolId: string) {
  (await cookies()).set(SCHOOL_COOKIE, schoolId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function rememberedSchool(): Promise<string | undefined> {
  return (await cookies()).get(SCHOOL_COOKIE)?.value || undefined;
}

/**
 * Resolves the signed-in user once per request: auth session → the person's school accounts (Users rows)
 * → the school to work in → that school's Staff row. The cookie only chooses among schools the person
 * really belongs to; it never grants access by itself.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  await connection(); // always request-time: never prerender session-dependent pages
  await ensureDemoData();
  const session = await getAuthProvider().getSession();
  if (!session) return { status: "anonymous" };
  const dir = getDirectory();
  const preferred = await rememberedSchool();
  const schools = await dir.schools();
  const names = new Map(schools.map((s) => [s.school_id, s.name]));
  const closed = new Set(schools.filter((s) => s.status !== "active").map((s) => s.school_id));
  const accounts = (await dir.memberships((u) => u.auth_user_id === session.authUserId && u.account_status === "active"))
    .filter((m) => !closed.has(m.school_id)) // paused or closed schools cannot be signed in to
    .sort((a, b) => Number(b.school_id === preferred) - Number(a.school_id === preferred));
  const usable: { user: (typeof accounts)[number]["user"]; school_id: string; full_name: string }[] = [];
  for (const m of accounts) {
    const staff = await dir.reposFor(m.school_id).staff.findById(m.user.staff_id);
    if (staff && staff.employment_status === "active") usable.push({ user: m.user, school_id: m.school_id, full_name: staff.full_name });
  }
  const found = usable[0];
  if (!found) return { status: "expired" };
  const { user } = found;
  const age = Date.now() / 1000 - session.signedInAt;
  if (age > sessionMaxAgeSeconds(user.role)) return { status: "expired" };
  return {
    status: "ok",
    mustChangePassword: user.must_change_password,
    schools: usable
      .map((u) => ({ school_id: u.school_id, name: names.get(u.school_id) ?? u.school_id }))
      .sort((a, b) => a.name.localeCompare(b.name, "vi")),
    actor: {
      school_id: found.school_id,
      school_name: names.get(found.school_id),
      user_id: user.user_id,
      staff_id: user.staff_id,
      role: user.role,
      email: user.email,
      username: user.username,
      full_name: found.full_name,
    },
  };
});

/** For pages: redirects anonymous/expired users to login and enforces a permission. */
export async function requirePageActor(permission?: Permission, opts: { allowPendingPasswordChange?: boolean } = {}): Promise<Actor> {
  const s = await getSessionState();
  if (s.status === "anonymous") redirect("/login");
  if (s.status === "expired") redirect("/logout?reason=expired");
  if (s.mustChangePassword && !opts.allowPendingPasswordChange) redirect("/account/password?required=1");
  if (permission && !can(s.actor.role, permission)) redirect("/forbidden");
  return s.actor;
}

/** For server actions and route handlers: throws instead of redirecting. */
export async function requireActor(permission?: Permission): Promise<Actor> {
  const s = await getSessionState();
  if (s.status !== "ok") throw new AuthorizationError("Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.");
  if (permission && !can(s.actor.role, permission)) throw new AuthorizationError();
  return s.actor;
}

/**
 * Services for a signed-in person, limited to their current school. Every page, action and route
 * that touches school data must get its services from here, with the actor from requireActor().
 */
/** One request-scoped Supabase client per request, carrying the signed-in person's login. */
const userClient = cache(() => supabaseServerClient());

/**
 * The school's repositories for this request. With DATA_AS_USER they go through the person's own login,
 * so the database rules apply too; otherwise through the server key (the app's checks only).
 */
const requestRepos = cache((schoolId: string): Repositories => {
  if (!dataAsUser()) return getDirectory().reposFor(schoolId);
  return createRepositories(new ScopedDriver(new SupabaseDriver({ cacheTtlMs: 0 }, userClient), schoolId));
});

export function services(actor: Actor) {
  if (!actor?.school_id) throw new AuthorizationError();
  const dir = getDirectory();
  const repos = requestRepos(actor.school_id);
  const auth = getAuthProvider();
  return {
    attendance: attendanceService(repos),
    staff: staffService(repos, auth, dir),
    account: accountService(repos, auth, dir),
    students: studentService(repos),
    payroll: payrollService(repos),
    settings: settingsService(repos),
    studentAttendance: studentAttendanceService(repos),
    billing: billingService(repos),
    courses: courseService(repos),
    repos,
    auth,
  };
}

/**
 * The center's country, time zone and currency, for any signed-in person's pages (teachers too).
 * Read once per request.
 */
export const schoolLocale = cache(async (schoolId: string): Promise<SchoolLocale> => {
  return settingsService(requestRepos(schoolId)).locale();
});

/** Is this person allowed into the owner console (list, create and pause schools)? */
export function isPlatformOwner(actor: Actor): boolean {
  return isPlatformOwnerEmail(actor.email);
}

/** For owner console pages: signed in, and listed in PLATFORM_OWNERS. */
export async function requireOwnerPage(): Promise<Actor> {
  const actor = await requirePageActor();
  if (!isPlatformOwner(actor)) redirect("/forbidden");
  return actor;
}

/** The owner console's services. Back-office: runs on the server key, across schools. */
export function ownerServices() {
  return ownerService(getDirectory(), getAuthProvider(), isPlatformOwner);
}

/** Sign-in, sign-out and password-reset flows, which run before a school is known. No school data. */
export function authServices() {
  const dir = getDirectory();
  const auth = getAuthProvider();
  return { account: accountService(dir.reposFor(DEFAULT_SCHOOL_ID), auth, dir), auth };
}

export type ActionResult<T = unknown> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fields?: Record<string, string> };

/** Converts thrown errors into a safe result for the UI. Unknown errors are logged, never shown. */
export async function runAction<T>(name: string, fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  const res = await runActionRaw(name, fn, message);
  const t = makeT(await getLang());
  if (res.ok) return res.message ? { ...res, message: t(res.message) } : res;
  return { ...res, error: t(res.error), fields: res.fields && Object.fromEntries(Object.entries(res.fields).map(([k, v]) => [k, t(v)])) };
}

async function runActionRaw<T>(name: string, fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    if (e instanceof ValidationError) return { ok: false, error: e.message, fields: e.fields };
    if (e instanceof AppError) return { ok: false, error: e.message };
    if (e instanceof NotFoundError) return { ok: false, error: e.message };
    if (e instanceof StorageUnavailableError) return { ok: false, error: e.message };
    log.error(`action.${name}.failed`, errorInfo(e));
    return { ok: false, error: "Đã có lỗi xảy ra. Vui lòng thử lại." };
  }
}
