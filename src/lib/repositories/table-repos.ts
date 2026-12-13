import type { TableDriver } from "./driver";
import { NotFoundError } from "./driver";
import { DEFAULT_SETTINGS, type SchoolSettings } from "../domain/types";
import { newId, ID_PREFIX } from "../domain/ids";
import { isValidTimeZone } from "../domain/locale";
import { decodeRow, encodeRow, TABLES, type TableSchema } from "./schema";
import type { AppendLog, AttendanceRepo, EntityRepo, Repositories, SettingsRepo, UserRepo } from "./types";

function entityRepo<T extends object>(driver: TableDriver, schema: TableSchema): EntityRepo<T> {
  const idOf = (e: T) => String((e as Record<string, unknown>)[schema.idColumn]);
  const list = async (opts?: { fresh?: boolean }) =>
    (await driver.readAll(schema, opts)).map((r) => decodeRow<T>(schema, r));
  return {
    list,
    async findById(id) {
      return (await list()).find((e) => idOf(e) === id);
    },
    async create(entity) {
      if (!idOf(entity)) throw new Error(`${schema.name}: missing ${schema.idColumn}`);
      await driver.append(schema, [encodeRow(schema, entity as Record<string, unknown>)]);
      return entity;
    },
    async update(id, patch) {
      const current = (await list({ fresh: true })).find((e) => idOf(e) === id);
      if (!current) throw new NotFoundError(`${schema.name} ${id}`);
      const next = { ...current, ...patch, [schema.idColumn]: id } as T;
      await driver.updateById(schema, id, encodeRow(schema, next as Record<string, unknown>));
      return next;
    },
  };
}

function appendLog<T extends object>(driver: TableDriver, schema: TableSchema): AppendLog<T> {
  return {
    async append(entry) {
      await driver.append(schema, [encodeRow(schema, entry as Record<string, unknown>)]);
    },
    async list() {
      return (await driver.readAll(schema)).map((r) => decodeRow<T>(schema, r));
    },
  };
}

const norm = (s: string) => s.trim().toLowerCase();

function settingsRepo(driver: TableDriver): SettingsRepo {
  const schema = TABLES.settings;
  type Row = { setting_id: string; setting_name: string; setting_value: string };
  return {
    async get() {
      const rows = (await driver.readAll(schema)).map((r) => decodeRow<Row>(schema, r));
      const map = new Map(rows.map((r) => [r.setting_name, r.setting_value]));
      const num = (k: keyof SchoolSettings, d: number | null) => {
        const v = map.get(k);
        if (v == null || v === "") return d;
        const x = Number(v);
        return Number.isFinite(x) ? x : d;
      };
      return {
        school_name: map.get("school_name") || DEFAULT_SETTINGS.school_name,
        school_latitude: num("school_latitude", null),
        school_longitude: num("school_longitude", null),
        attendance_radius_m: num("attendance_radius_m", DEFAULT_SETTINGS.attendance_radius_m)!,
        gps_accuracy_threshold_m: num("gps_accuracy_threshold_m", DEFAULT_SETTINGS.gps_accuracy_threshold_m)!,
        max_position_age_s: num("max_position_age_s", DEFAULT_SETTINGS.max_position_age_s)!,
        auto_approve_verified: map.has("auto_approve_verified")
          ? map.get("auto_approve_verified")!.toLowerCase() === "true"
          : DEFAULT_SETTINGS.auto_approve_verified,
        work_start_time: map.get("work_start_time") ?? DEFAULT_SETTINGS.work_start_time,
        late_grace_minutes: num("late_grace_minutes", DEFAULT_SETTINGS.late_grace_minutes)!,
        bank_bin: map.get("bank_bin") ?? "",
        bank_account_no: map.get("bank_account_no") ?? "",
        bank_account_name: map.get("bank_account_name") ?? "",
        default_meal_days_per_month: num("default_meal_days_per_month", DEFAULT_SETTINGS.default_meal_days_per_month)!,
        // Centers saved before these settings existed read as Vietnam, exactly as they worked then.
        country: map.get("country") || DEFAULT_SETTINGS.country,
        time_zone: isValidTimeZone(map.get("time_zone") ?? "") ? map.get("time_zone")! : DEFAULT_SETTINGS.time_zone,
        currency: map.get("currency") || DEFAULT_SETTINGS.currency,
        payment_method: map.get("payment_method") === "own_qr" ? "own_qr" : "vietqr",
        payment_qr_image: map.get("payment_qr_image") ?? "",
        payment_instructions: map.get("payment_instructions") ?? "",
        courses_enabled: (map.get("courses_enabled") ?? "").toLowerCase() === "true",
        unexcused_uses_session: map.has("unexcused_uses_session")
          ? map.get("unexcused_uses_session")!.toLowerCase() === "true"
          : DEFAULT_SETTINGS.unexcused_uses_session,
      };
    },
    async save(settings) {
      const rows = (await driver.readAll(schema, { fresh: true })).map((r) => decodeRow<Row>(schema, r));
      const byName = new Map(rows.map((r) => [r.setting_name, r]));
      const toAppend = [];
      for (const [name, value] of Object.entries(settings)) {
        const str = value == null ? "" : String(value);
        const existing = byName.get(name);
        if (existing) {
          if (existing.setting_value !== str)
            await driver.updateById(schema, existing.setting_id, encodeRow(schema, { ...existing, setting_value: str }));
        } else {
          toAppend.push(encodeRow(schema, { setting_id: newId(ID_PREFIX.setting), setting_name: name, setting_value: str }));
        }
      }
      if (toAppend.length) await driver.append(schema, toAppend);
    },
  };
}

export function createRepositories(driver: TableDriver): Repositories {
  const users = entityRepo<import("../domain/types").User>(driver, TABLES.users);
  const userRepo: UserRepo = {
    ...users,
    async findByAuthUserId(id) {
      return (await users.list()).find((u) => u.auth_user_id === id);
    },
    async findByUsername(username) {
      return (await users.list()).find((u) => norm(u.username) === norm(username));
    },
    async findByEmail(email) {
      return (await users.list()).find((u) => norm(u.email) === norm(email));
    },
    async findByStaffId(staffId) {
      return (await users.list()).find((u) => u.staff_id === staffId);
    },
  };
  const att = entityRepo<import("../domain/types").Attendance>(driver, TABLES.attendance);
  const attendance: AttendanceRepo = {
    ...att,
    async listByStaff(staffId, opts) {
      return (await att.list(opts)).filter((a) => a.staff_id === staffId);
    },
    async listByDateRange(from, to) {
      return (await att.list()).filter((a) => a.attendance_date >= from && a.attendance_date <= to);
    },
  };
  const payroll = entityRepo<import("../domain/types").PayrollSummary>(driver, TABLES.payroll);
  const withCreateMany = <T extends object>(schema: TableSchema) => {
    const repo = entityRepo<T>(driver, schema);
    return {
      ...repo,
      async createMany(rows: T[]) {
        if (rows.length) await driver.append(schema, rows.map((r) => encodeRow(schema, r as Record<string, unknown>)));
      },
    };
  };
  return {
    users: userRepo,
    staff: entityRepo(driver, TABLES.staff),
    attendance,
    attendanceAudit: appendLog(driver, TABLES.attendanceAudit),
    adminAudit: appendLog(driver, TABLES.adminAudit),
    students: entityRepo(driver, TABLES.students),
    classes: entityRepo(driver, TABLES.classes),
    settings: settingsRepo(driver),
    studentAttendance: withCreateMany<import("../domain/types").StudentAttendance>(TABLES.studentAttendance),
    invoices: withCreateMany<import("../domain/types").Invoice>(TABLES.invoices),
    courses: entityRepo(driver, TABLES.courses),
    classSchedules: entityRepo(driver, TABLES.classSchedules),
    classSessions: withCreateMany<import("../domain/courses").ClassSession>(TABLES.classSessions),
    enrollments: entityRepo(driver, TABLES.enrollments),
    invoiceLines: withCreateMany<import("../domain/courses").InvoiceLine>(TABLES.invoiceLines),
    payroll: {
      ...payroll,
      async createMany(rows) {
        if (rows.length)
          await driver.append(TABLES.payroll, rows.map((r) => encodeRow(TABLES.payroll, r as unknown as Record<string, unknown>)));
      },
    },
  };
}
