import type { Repositories } from "../repositories/types";
import type { AuthProvider } from "../auth/types";
import type { Actor, User } from "../domain/types";
import { ValidationError } from "../errors";
import { parse, passwordSchema } from "../validation/schemas";
import { INTERNAL_EMAIL_DOMAIN_VALUE } from "./constants";
import { auditAdmin } from "./audit";
import { log } from "../logger";

const GENERIC_LOGIN_ERROR = "Sai tên đăng nhập/e-mail hoặc mật khẩu.";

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
function recordFailure(key: string) {
  failures.set(key, [...(failures.get(key) ?? []), Date.now()]);
}

export function accountService(repos: Repositories, auth: AuthProvider) {
  async function resolveUser(identifier: string): Promise<User | undefined> {
    const id = identifier.trim().toLowerCase();
    if (!id) return undefined;
    return id.includes("@") ? repos.users.findByEmail(id) : repos.users.findByUsername(id);
  }

  return {
    GENERIC_LOGIN_ERROR,

    async login(identifier: string, password: string, clientKey = "") {
      const key = `${identifier.trim().toLowerCase()}|${clientKey}`;
      if (throttled(key)) return { ok: false as const, error: "Thử quá nhiều lần. Vui lòng đợi 15 phút rồi thử lại." };
      if (!identifier || !password || password.length > 128) return { ok: false as const, error: GENERIC_LOGIN_ERROR };

      const user = await resolveUser(identifier);
      // Username lookup happens only on the server; the e-mail is never returned to the browser.
      const email = user?.email ?? (identifier.includes("@") ? identifier.trim().toLowerCase() : "");
      const res = email ? await auth.signIn(email, password) : { ok: false as const };
      if (!res.ok || !user || user.auth_user_id !== res.authUserId || user.account_status !== "active") {
        if (res.ok) await auth.signOut();
        recordFailure(key);
        log.info("auth.login_failed", { reason: !res.ok ? "credentials" : "account" });
        return { ok: false as const, error: GENERIC_LOGIN_ERROR };
      }
      const staff = await repos.staff.findById(user.staff_id);
      if (!staff || staff.employment_status !== "active") {
        await auth.signOut();
        return { ok: false as const, error: GENERIC_LOGIN_ERROR };
      }
      failures.delete(key);
      await repos.users.update(user.user_id, { last_login_at: new Date().toISOString() }).catch(() => undefined);
      log.info("auth.login", { user_id: user.user_id, role: user.role });
      return { ok: true as const, role: user.role, mustChangePassword: user.must_change_password };
    },

    async changePassword(actor: Actor, current: string, next: string, confirm: string) {
      if (next !== confirm) throw new ValidationError("Mật khẩu mới nhập lại không khớp.");
      const pw = parse(passwordSchema, next);
      if (pw === current) throw new ValidationError("Hãy chọn mật khẩu khác mật khẩu hiện tại.");
      const user = await repos.users.findById(actor.user_id);
      if (!user) throw new ValidationError("Không tìm thấy tài khoản.");
      if (!(await auth.verifyPassword(user.email, current))) throw new ValidationError("Mật khẩu hiện tại không đúng.");
      await auth.updatePassword(user.auth_user_id, pw);
      await repos.users.update(user.user_id, { must_change_password: false, updated_at: new Date().toISOString() });
      await auditAdmin(repos, { entity_type: "user", entity_id: user.user_id, action: "password_changed", old: null, new: null, by: user.user_id });
    },

    /** Always succeeds from the caller's point of view, to avoid revealing which accounts exist. */
    async requestPasswordReset(identifier: string) {
      const user = await resolveUser(identifier);
      if (!user || user.account_status !== "active") return;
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
      const user = await repos.users.findByAuthUserId(authUserId);
      if (user) {
        await repos.users.update(user.user_id, { must_change_password: false, updated_at: new Date().toISOString() });
        await auditAdmin(repos, { entity_type: "user", entity_id: user.user_id, action: "password_reset_completed", old: null, new: null, by: user.user_id });
      }
    },
  };
}
