import type { Repositories } from "../repositories/types";
import type { AuthProvider } from "../auth/types";
import type { Actor, Role, Staff, User } from "../domain/types";
import { can } from "../domain/permissions";
import { newId, ID_PREFIX } from "../domain/ids";
import { AuthorizationError, ConflictError, ValidationError } from "../errors";
import { NotFoundError } from "../repositories/driver";
import { parse, passwordSchema, staffCreateSchema, staffUpdateSchema } from "../validation/schemas";
import { INTERNAL_EMAIL_DOMAIN_VALUE } from "./constants";
import { assertCan, diff } from "./util";
import { auditAdmin } from "./audit";
import { log, errorInfo } from "../logger";
import { singleSchoolDirectory, type Directory } from "../repositories/directory";

const SHARED_LOGIN_ERROR = "Người này cũng làm việc ở trường khác. Họ cần tự đổi mật khẩu hoặc e-mail của mình.";

export interface StaffWithAccount extends Staff {
  account?: User;
}

export function staffService(repos: Repositories, auth: AuthProvider, dir: Directory = singleSchoolDirectory(repos)) {
  /**
   * One login (auth account) can belong to several schools. A school may only change the login itself
   * (password, e-mail, disabling it) when nobody else shares it; otherwise an admin of one school could
   * take over the person's access to another school.
   */
  async function loginIsShared(authUserId: string, userId: string) {
    if (!authUserId) return false;
    return (await dir.memberships((u) => u.auth_user_id === authUserId)).some((m) => m.user.user_id !== userId);
  }

  function assertCanManageRole(actor: Actor, role: Role) {
    if (role === "principal" && !can(actor.role, "staff:manage_principal"))
      throw new AuthorizationError("Chỉ hiệu trưởng mới tạo hoặc sửa được tài khoản hiệu trưởng.");
  }

  async function assertUnique(username: string, email: string, exceptUserId?: string) {
    const users = await repos.users.list({ fresh: true });
    if (users.some((u) => u.user_id !== exceptUserId && u.username.toLowerCase() === username))
      throw new ConflictError("Tên đăng nhập đã được dùng.");
    if (email && users.some((u) => u.user_id !== exceptUserId && u.email.toLowerCase() === email))
      throw new ConflictError("E-mail đã được dùng cho tài khoản khác.");
  }

  const loginEmail = (email: string, username: string) => email || `${username}@${INTERNAL_EMAIL_DOMAIN_VALUE}`;

  return {
    async list(actor: Actor): Promise<StaffWithAccount[]> {
      assertCan(actor, "staff:manage");
      const [staff, users] = await Promise.all([repos.staff.list(), repos.users.list()]);
      const byStaff = new Map(users.map((u) => [u.staff_id, u]));
      return staff
        .map((s) => ({ ...s, account: byStaff.get(s.staff_id) }))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
    },

    async get(actor: Actor, staffId: string): Promise<StaffWithAccount> {
      assertCan(actor, "staff:manage");
      const s = await repos.staff.findById(staffId);
      if (!s) throw new NotFoundError("nhân sự");
      return { ...s, account: await repos.users.findByStaffId(staffId) };
    },

    /** Creates the staff profile, the auth account and the Users link. */
    async create(actor: Actor, raw: unknown) {
      assertCan(actor, "staff:manage");
      const input = parse(staffCreateSchema, raw);
      assertCanManageRole(actor, input.role);
      await assertUnique(input.username, input.email);

      const authEmail = loginEmail(input.email, input.username);
      // Someone who already works at another school keeps their one login (and password): it is added here.
      // assertUnique() above already refused an e-mail used in this school, so any match is elsewhere.
      const elsewhere = input.email && dir.multiSchool ? await dir.memberships((u) => u.email.toLowerCase() === input.email) : [];
      const existingLogins = new Set(elsewhere.map((m) => m.user.auth_user_id).filter(Boolean));
      if (existingLogins.size > 1) throw new ConflictError("Đã có tài khoản dùng e-mail này.");
      const linked = existingLogins.size === 1;
      if (!linked && !input.initial_password)
        throw new ValidationError("Vui lòng nhập mật khẩu tạm.", { initial_password: "Vui lòng nhập mật khẩu tạm." });
      // 1) Auth account first: if it fails nothing is written to the database.
      const authUserId = linked
        ? [...existingLogins][0]
        : await auth.adminCreateUser(authEmail, input.initial_password).catch((e: Error) => {
            log.warn("staff.auth_create_failed", errorInfo(e));
            throw new ConflictError(/already/i.test(e.message) ? "Đã có tài khoản dùng e-mail này." : "Không tạo được tài khoản đăng nhập. Vui lòng thử lại.");
          });
      const ts = new Date().toISOString();
      const staff: Staff = {
        staff_id: newId(ID_PREFIX.staff),
        full_name: input.full_name,
        email: input.email,
        username: input.username,
        phone: input.phone,
        job_title: input.job_title,
        role: input.role,
        employment_status: "active",
        hourly_rate: input.hourly_rate,
        start_date: input.start_date,
        profile_picture_url: input.profile_picture_url,
        ...(input.pay_type ? { pay_type: input.pay_type } : {}),
        ...(input.session_rate != null ? { session_rate: input.session_rate } : {}),
        created_at: ts,
        updated_at: ts,
      };
      const user: User = {
        user_id: newId(ID_PREFIX.user),
        auth_user_id: authUserId,
        email: authEmail,
        username: input.username,
        role: input.role,
        staff_id: staff.staff_id,
        account_status: "active",
        must_change_password: !linked,
        created_at: ts,
        updated_at: ts,
        last_login_at: "",
      };
      try {
        await repos.staff.create(staff);
        await repos.users.create(user);
      } catch (e) {
        // Compensate: block the orphan login so it cannot be used (never a login shared with another school).
        if (!linked) await auth.adminSetDisabled(authUserId, true).catch(() => undefined);
        log.error("staff.create_failed_after_auth", { staff_id: staff.staff_id, ...errorInfo(e) });
        throw e;
      }
      const { initial_password: _pw, ...safe } = input;
      void _pw;
      await auditAdmin(repos, { entity_type: "staff", entity_id: staff.staff_id, action: "create", old: null, new: { ...safe, linked_existing_login: linked }, by: actor.user_id });
      log.info("staff.created", { staff_id: staff.staff_id, role: staff.role, linked });
      return Object.assign(staff, { linkedExistingLogin: linked });
    },

    async update(actor: Actor, staffId: string, raw: unknown, reason = "") {
      assertCan(actor, "staff:manage");
      const input = parse(staffUpdateSchema, raw);
      const current = await repos.staff.findById(staffId);
      if (!current) throw new NotFoundError("nhân sự");
      assertCanManageRole(actor, current.role);
      assertCanManageRole(actor, input.role);
      if (staffId === actor.staff_id && input.role !== current.role)
        throw new AuthorizationError("Bạn không thể tự đổi vai trò của mình.");
      const account = await repos.users.findByStaffId(staffId);
      await assertUnique(input.username, input.email, account?.user_id);

      const ts = new Date().toISOString();
      if (account) {
        const newEmail = loginEmail(input.email, input.username);
        if (newEmail !== account.email) {
          if (await loginIsShared(account.auth_user_id, account.user_id)) throw new AuthorizationError(SHARED_LOGIN_ERROR);
          await auth.adminUpdateEmail(account.auth_user_id, newEmail);
        }
        const updatedUser = await repos.users.update(account.user_id, { email: newEmail, username: input.username, role: input.role, updated_at: ts });
        const du = diff(account, updatedUser);
        if (Object.keys(du.new).length)
          await auditAdmin(repos, { entity_type: "user", entity_id: account.user_id, action: "update", old: du.old, new: du.new, by: actor.user_id, reason });
      }
      // Pay fields the form left out (courses switched off) keep their stored values.
      const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Partial<Staff>;
      const updated = await repos.staff.update(staffId, { ...patch, updated_at: ts });
      const d = diff(current, updated);
      if (Object.keys(d.new).length)
        await auditAdmin(repos, { entity_type: "staff", entity_id: staffId, action: "update", old: d.old, new: d.new, by: actor.user_id, reason });
      return updated;
    },

    /** Deactivate keeps every historical record; it only blocks login and hides from active lists. */
    async setActive(actor: Actor, staffId: string, active: boolean, reason: string) {
      assertCan(actor, "staff:manage");
      if (staffId === actor.staff_id) throw new AuthorizationError("Bạn không thể tự cho mình nghỉ việc.");
      if (!active && !reason.trim()) throw new ValidationError("Vui lòng nhập lý do cho nghỉ việc.");
      const current = await repos.staff.findById(staffId);
      if (!current) throw new NotFoundError("nhân sự");
      assertCanManageRole(actor, current.role);
      const account = await repos.users.findByStaffId(staffId);
      const ts = new Date().toISOString();
      if (account) {
        // A shared login stays usable for the person's other schools; this school's account is still disabled below.
        if (!(await loginIsShared(account.auth_user_id, account.user_id))) await auth.adminSetDisabled(account.auth_user_id, !active);
        await repos.users.update(account.user_id, { account_status: active ? "active" : "disabled", updated_at: ts });
      }
      await repos.staff.update(staffId, { employment_status: active ? "active" : "inactive", updated_at: ts });
      await auditAdmin(repos, { entity_type: "staff", entity_id: staffId, action: active ? "reactivate" : "deactivate", old: { employment_status: current.employment_status }, new: { employment_status: active ? "active" : "inactive" }, by: actor.user_id, reason });
    },

    /** Admin sets a temporary password; the user must change it at next sign-in. */
    async adminResetPassword(actor: Actor, staffId: string, tempPassword: string) {
      assertCan(actor, "staff:manage");
      const pw = parse(passwordSchema, tempPassword);
      const current = await repos.staff.findById(staffId);
      if (!current) throw new NotFoundError("nhân sự");
      assertCanManageRole(actor, current.role);
      const account = await repos.users.findByStaffId(staffId);
      if (!account) throw new NotFoundError("tài khoản đăng nhập");
      if (await loginIsShared(account.auth_user_id, account.user_id)) throw new AuthorizationError(SHARED_LOGIN_ERROR);
      await auth.updatePassword(account.auth_user_id, pw);
      await repos.users.update(account.user_id, { must_change_password: true, updated_at: new Date().toISOString() });
      await auditAdmin(repos, { entity_type: "user", entity_id: account.user_id, action: "admin_password_reset", old: null, new: null, by: actor.user_id });
    },
  };
}
