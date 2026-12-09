import type { AuthProvider } from "../auth/types";
import type { Directory } from "../repositories/directory";
import { DEFAULT_SETTINGS, type Actor, type School, type Staff, type User } from "../domain/types";
import { newId, ID_PREFIX } from "../domain/ids";
import { AuthorizationError, ConflictError, ValidationError } from "../errors";
import { NotFoundError } from "../repositories/driver";
import { parse, schoolCreateSchema } from "../validation/schemas";
import { auditAdmin } from "./audit";
import { log, errorInfo } from "../logger";

export interface SchoolOverview extends School {
  staff: number;
  students: number;
  classes: number;
  principals: string[];
}

/**
 * The owner console: the person who runs this deployment lists, creates and pauses schools.
 * Back-office work across schools, so it runs on the server key through the directory, and only for
 * logins listed as platform owners (checked by the caller with `isPlatformOwner`, and again here).
 */
export function ownerService(dir: Directory, auth: AuthProvider, isOwner: (actor: Actor) => boolean) {
  function assertOwner(actor: Actor) {
    if (!isOwner(actor)) throw new AuthorizationError();
    if (!dir.multiSchool) throw new AuthorizationError("Cần bật chế độ nhiều trường (MULTI_SCHOOL) để quản lý các trường.");
  }

  return {
    async list(actor: Actor): Promise<SchoolOverview[]> {
      assertOwner(actor);
      const schools = await dir.schools({ fresh: true });
      return Promise.all(
        schools.map(async (s) => {
          const r = dir.reposFor(s.school_id);
          const [staff, students, classes] = await Promise.all([r.staff.list(), r.students.list(), r.classes.list()]);
          const active = staff.filter((x) => x.employment_status === "active");
          return {
            ...s,
            staff: active.length,
            students: students.filter((x) => x.status === "active").length,
            classes: classes.filter((x) => x.status === "active").length,
            principals: active.filter((x) => x.role === "principal").map((x) => x.full_name),
          };
        }),
      );
    },

    /**
     * Creates a school with its own settings and its first principal. If the principal's e-mail already
     * has a login (for example at another school), that login is added to the new school and keeps its
     * password; otherwise a new login is made with the temporary password, to be changed at first sign-in.
     */
    async create(actor: Actor, raw: unknown) {
      assertOwner(actor);
      const input = parse(schoolCreateSchema, raw);
      const schools = await dir.schools({ fresh: true });
      if (schools.some((s) => s.code.toLowerCase() === input.code))
        throw new ValidationError("Mã trường này đã được dùng.", { code: "Mã trường này đã được dùng." });

      const existing = await dir.memberships((u) => u.email.toLowerCase() === input.principal_email);
      const logins = new Set(existing.map((m) => m.user.auth_user_id).filter(Boolean));
      if (logins.size > 1) throw new ConflictError("E-mail này gắn với nhiều tài khoản. Vui lòng dùng e-mail khác.");
      let authUserId = [...logins][0] ?? "";
      const linked = !!authUserId;
      if (!linked) {
        if (!input.initial_password)
          throw new ValidationError("Vui lòng nhập mật khẩu tạm cho hiệu trưởng.", { initial_password: "Vui lòng nhập mật khẩu tạm cho hiệu trưởng." });
        authUserId = await auth.adminCreateUser(input.principal_email, input.initial_password).catch((e: Error) => {
          log.warn("owner.auth_create_failed", errorInfo(e));
          throw new ConflictError(
            /already/i.test(e.message)
              ? "E-mail này đã có tài khoản đăng nhập nhưng chưa thuộc trường nào. Vui lòng dùng e-mail khác."
              : "Không tạo được tài khoản đăng nhập. Vui lòng thử lại.",
          );
        });
      }

      const ts = new Date().toISOString();
      const school: School = { school_id: newId(ID_PREFIX.school), name: input.name, code: input.code, status: "active", created_at: ts, updated_at: ts };
      const staff: Staff = {
        staff_id: newId(ID_PREFIX.staff), full_name: input.principal_name, email: input.principal_email, username: input.principal_username,
        phone: "", job_title: "Hiệu trưởng", role: "principal", employment_status: "active", hourly_rate: 0, start_date: "",
        profile_picture_url: "", created_at: ts, updated_at: ts,
      };
      const user: User = {
        user_id: newId(ID_PREFIX.user), auth_user_id: authUserId, email: input.principal_email, username: input.principal_username,
        role: "principal", staff_id: staff.staff_id, account_status: "active", must_change_password: !linked,
        created_at: ts, updated_at: ts, last_login_at: "",
      };
      try {
        await dir.createSchool(school);
        const repos = dir.reposFor(school.school_id);
        await repos.settings.save({ ...DEFAULT_SETTINGS, school_name: input.name });
        await repos.staff.create(staff);
        await repos.users.create(user);
        await auditAdmin(repos, {
          entity_type: "school", entity_id: school.school_id, action: "create", old: null,
          new: { name: input.name, code: input.code, principal: input.principal_email, linked_existing_login: linked }, by: actor.user_id,
        });
      } catch (e) {
        // A brand-new login that did not get its school is blocked so it cannot be used.
        if (!linked) await auth.adminSetDisabled(authUserId, true).catch(() => undefined);
        log.error("owner.create_school_failed", { school_id: school.school_id, ...errorInfo(e) });
        throw e;
      }
      log.info("owner.school_created", { school_id: school.school_id, linked });
      return { school, linked };
    },

    /** Pausing blocks sign-in to that school (nothing is deleted); resuming reopens it. */
    async setStatus(actor: Actor, schoolId: string, status: "active" | "paused") {
      assertOwner(actor);
      if (status !== "active" && status !== "paused") throw new ValidationError("Trạng thái không hợp lệ.");
      if (status === "paused" && schoolId === actor.school_id)
        throw new ValidationError("Bạn không thể tạm dừng trường mà bạn đang làm việc. Hãy chuyển sang trường khác trước.");
      const before = (await dir.schools({ fresh: true })).find((s) => s.school_id === schoolId);
      if (!before) throw new NotFoundError("trường");
      const after = await dir.updateSchool(schoolId, { status });
      await auditAdmin(dir.reposFor(schoolId), { entity_type: "school", entity_id: schoolId, action: status === "paused" ? "pause" : "resume", old: { status: before.status }, new: { status }, by: actor.user_id });
      log.info("owner.school_status", { school_id: schoolId, status });
      return after;
    },
  };
}
