import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getRepos } from "./repositories";
import { getAuthProvider } from "./auth";
import { sessionMaxAgeSeconds } from "./config";
import type { Actor } from "./domain/types";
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
import { log, errorInfo } from "./logger";
import { ensureDemoData } from "./demo-seed";
import { getLang } from "./i18n/server";
import { makeT } from "./i18n/core";

export type SessionState =
  | { status: "anonymous" }
  | { status: "expired" }
  | { status: "ok"; actor: Actor; mustChangePassword: boolean };

/** Resolves the signed-in user once per request: auth session → Users row → Staff row. */
export const getSessionState = cache(async (): Promise<SessionState> => {
  await connection(); // always request-time: never prerender session-dependent pages
  await ensureDemoData();
  const session = await getAuthProvider().getSession();
  if (!session) return { status: "anonymous" };
  const repos = getRepos();
  const user = await repos.users.findByAuthUserId(session.authUserId);
  if (!user || user.account_status !== "active") return { status: "expired" };
  const staff = await repos.staff.findById(user.staff_id);
  if (!staff || staff.employment_status !== "active") return { status: "expired" };
  const age = Date.now() / 1000 - session.signedInAt;
  if (age > sessionMaxAgeSeconds(user.role)) return { status: "expired" };
  return {
    status: "ok",
    mustChangePassword: user.must_change_password,
    actor: {
      user_id: user.user_id,
      staff_id: user.staff_id,
      role: user.role,
      email: user.email,
      username: user.username,
      full_name: staff.full_name,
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

export function services() {
  const repos = getRepos();
  const auth = getAuthProvider();
  return {
    attendance: attendanceService(repos),
    staff: staffService(repos, auth),
    account: accountService(repos, auth),
    students: studentService(repos),
    payroll: payrollService(repos),
    settings: settingsService(repos),
    studentAttendance: studentAttendanceService(repos),
    billing: billingService(repos),
    repos,
    auth,
  };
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
