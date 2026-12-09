import type { Repositories } from "../repositories/types";
import type { AuthProvider } from "../auth/types";
import type { Actor } from "../domain/types";
import { ValidationError } from "../errors";
import { parse, passwordSchema } from "../validation/schemas";
import { INTERNAL_EMAIL_DOMAIN_VALUE } from "./constants";
import { auditAdmin } from "./audit";
import { log } from "../logger";
import { singleSchoolDirectory, type Directory, type Membership } from "../repositories/directory";

const GENERIC_LOGIN_ERROR = "Sai tên đăng nhập/e-mail hoặc mật khẩu.";
const AMBIGUOUS_USERNAME_ERROR = "Tên đăng nhập này có ở nhiều trường. Vui lòng đăng nhập bằng e-mail.";

/** Best-effort, per-instance brute-force throttle (Supabase also rate-limits sign-ins). */
const failures = new Map<string, number[]>();
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;

function throttled(key: string) {
  const now = Date.now();
  const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(key, list);
  return list.length >= MAX_FAILURES;
}
const norm = (s: string) => s.trim().toLowerCase();
function recordFailure(key: string) {
  failures.set(key, [...(failures.get(key) ?? []), Date.now()]);
}

/**
 * Sign-in and password flows. These run before a school is chosen, so they look a login up across
 * schools through the directory, then do every write in that person's own school.
 * `repos` is only used in single-school mode (tests and the default directory).
 */
export function accountService(repos: Repositories, auth: AuthProvider, dir: Directory = singleSchoolDirectory(repos)) {
  /** Every school account that matches the identifier (same e-mail or same username). */
  async function resolve(identifier: string): Promise<Membership[]> {
    const id = identifier.trim().toLowerCase();
    if (!id) return [];
    return dir.memberships((u) => (id.includes("@") ? norm(u.email) === id : norm(u.username) === id));
  }

  /** The person's usable school accounts (active account, active staff record, school not paused), the preferred school first. */
  async function usable(list: Membership[], authUserId: string, preferredSchoolId?: string) {
    const closed = new Set((await dir.schools()).filter((s) => s.status !== "active").map((s) => s.school_id));
    const out: Membership[] = [];
    for (const m of list) {
      if (m.user.auth_user_id !== authUserId || m.user.account_status !== "active" || closed.has(m.school_id)) continue;
      const staff = await dir.reposFor(m.school_id).staff.findById(m.user.staff_id);
      if (staff && staff.employment_status === "active") out.push(m);
    }
    return out.sort((a, b) => Number(b.school_id === preferredSchoolId) - Number(a.school_id === preferredSchoolId));
  }

  return {
    GENERIC_LOGIN_ERROR,

    /** `preferredSchoolId` (the school last used on this device) wins when the person belongs to several. */
    async login(identifier: string, password: string, clientKey = "", preferredSchoolId?: string) {
      const key = `${identifier.trim().toLowerCase()}|${clientKey}`;
      if (throttled(key)) return { ok: false as const, error: "Thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại." };
      if (!identifier || !password || password.length > 128) return { ok: false as const, error: GENERIC_LOGIN_ERROR };

      const candidates = await resolve(identifier);
      // The same username can exist in two schools for two different people: the e-mail tells them apart.
      if (new Set(candidates.map((m) => m.user.auth_user_id)).size > 1) {
        recordFailure(key);
        log.info("auth.login_failed", { reason: "ambiguous_username" });
        return { ok: false as const, error: AMBIGUOUS_USERNAME_ERROR };
      }
      // Username lookup happens only on the server; the e-mail is never returned to the browser.
      const email = candidates[0]?.user.email ?? (identifier.includes("@") ? identifier.trim().toLowerCase() : "");
      const res = email ? await auth.signIn(email, password) : { ok: false as const };
      const accounts = res.ok ? await usable(candidates, res.authUserId, preferredSchoolId) : [];
      if (!res.ok || accounts.length === 0) {
        if (res.ok) await auth.signOut();
        recordFailure(key);
        log.info("auth.login_failed", { reason: !res.ok ? "credentials" : "account" });
        return { ok: false as const, error: GENERIC_LOGIN_ERROR };
      }
      const { user, school_id } = accounts[0];
      failures.delete(key);
      await dir.reposFor(school_id).users.update(user.user_id, { last_login_at: new Date().toISOString() }).catch(() => undefined);
      log.info("auth.login", { user_id: user.user_id, role: user.role, school_id });
      return { ok: true as const, role: user.role, mustChangePassword: user.must_change_password, schoolId: school_id, schoolCount: accounts.length };
    },

    async changePassword(actor: Actor, current: string, next: string, confirm: string) {
      if (next !== confirm) throw new ValidationError("Mật khẩu mới nhập lại không khớp.");
      const pw = parse(passwordSchema, next);
      if (pw === current) throw new ValidationError("Hãy chọn mật khẩu khác mật khẩu hiện tại.");
      const schoolRepos = dir.reposFor(actor.school_id);
      const user = await schoolRepos.users.findById(actor.user_id);
      if (!user) throw new ValidationError("Không tìm thấy tài khoản.");
      if (!(await auth.verifyPassword(user.email, current))) throw new ValidationError("Mật khẩu hiện tại không đúng.");
      await auth.updatePassword(user.auth_user_id, pw);
      // One password serves every school the person belongs to, so clear the "must change" flag everywhere.
      for (const m of await dir.memberships((u) => u.auth_user_id === user.auth_user_id)) {
        const r = dir.reposFor(m.school_id);
        if (m.user.must_change_password) await r.users.update(m.user.user_id, { must_change_password: false, updated_at: new Date().toISOString() });
      }
      await auditAdmin(schoolRepos, { entity_type: "user", entity_id: user.user_id, action: "password_changed", old: null, new: null, by: user.user_id });
    },

    /** Always succeeds from the caller's point of view, to avoid revealing which accounts exist. */
    async requestPasswordReset(identifier: string) {
      const found = await resolve(identifier);
      if (new Set(found.map((m) => m.user.auth_user_id)).size !== 1) return; // unknown, or ambiguous username
      const user = found.find((m) => m.user.account_status === "active")?.user;
      if (!user) return;
      if (user.email.endsWith(`@${INTERNAL_EMAIL_DOMAIN_VALUE}`)) {
        log.info("auth.reset_requested_no_email", { user_id: user.user_id });
        return; // No mailbox: an administrator must set a temporary password.
      }
      await auth.sendPasswordReset(user.email);
      log.info("auth.reset_requested", { user_id: user.user_id });
    },

    async completePasswordReset(token: string, next: string, confirm: string) {
      if (next !== confirm) throw new ValidationError("Mật khẩu mới nhập lại không khớp.");
      const pw = parse(passwordSchema, next);
      const authUserId = await auth.completePasswordReset(token, pw);
      if (!authUserId) throw new ValidationError("Liên kết đặt lại không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.");
      for (const { user, school_id } of await dir.memberships((u) => u.auth_user_id === authUserId)) {
        const r = dir.reposFor(school_id);
        await r.users.update(user.user_id, { must_change_password: false, updated_at: new Date().toISOString() });
        await auditAdmin(r, { entity_type: "user", entity_id: user.user_id, action: "password_reset_completed", old: null, new: null, by: user.user_id });
      }
    },
  };
}
