import type { Repositories } from "../repositories/types";
import type { Actor, PayrollSummary } from "../domain/types";
import { buildPayroll, summarizeHours } from "../domain/payroll";
import { monthStart, schoolDate, weekStart } from "../domain/time";
import { newId, ID_PREFIX } from "../domain/ids";
import { dateRangeSchema, parse } from "../validation/schemas";
import { ValidationError } from "../errors";
import { assertCan } from "./util";
import { auditAdmin } from "./audit";

export function payrollService(repos: Repositories) {
  return {
    /** Per-staff hours for today / this week / this month (the center's dates). */
    async hoursOverview(actor: Actor, now = new Date()) {
      assertCan(actor, "payroll:view");
      const today = schoolDate(now, (await repos.settings.get()).time_zone);
      const [staff, records] = await Promise.all([repos.staff.list(), repos.attendance.list()]);
      const ws = weekStart(today), ms = monthStart(today);
      return staff
        .filter((s) => s.employment_status === "active")
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
        .map((s) => {
          const mine = records.filter((r) => r.staff_id === s.staff_id);
          return {
            staff: s,
            day: summarizeHours(mine.filter((r) => r.attendance_date === today)),
            week: summarizeHours(mine.filter((r) => r.attendance_date >= ws && r.attendance_date <= today)),
            month: summarizeHours(mine.filter((r) => r.attendance_date >= ms && r.attendance_date <= today)),
          };
        });
    },

    async preview(actor: Actor, from: string, to: string, includeInactive = true) {
      assertCan(actor, "payroll:view");
      const range = parse(dateRangeSchema, { from, to });
      const [staff, records] = await Promise.all([repos.staff.list(), repos.attendance.listByDateRange(range.from, range.to)]);
      const relevant = staff.filter((s) => includeInactive || s.employment_status === "active");
      return buildPayroll(relevant, records, range.from, range.to)
        .filter((l) => l.staff.employment_status === "active" || l.hours.totalMinutes > 0 || l.hours.pendingRecords > 0)
        .sort((a, b) => a.staff.full_name.localeCompare(b.staff.full_name));
    },

    /** Saves a snapshot to Payroll_Summary (hourly rate as of generation time). */
    async generate(actor: Actor, from: string, to: string) {
      assertCan(actor, "payroll:view");
      const lines = await this.preview(actor, from, to);
      if (!lines.length) throw new ValidationError("Không có nhân sự nào có giờ công trong kỳ này.");
      const at = new Date().toISOString();
      const rows: PayrollSummary[] = lines.map((l) => ({
        payroll_id: newId(ID_PREFIX.payroll),
        staff_id: l.staff.staff_id,
        period_start: from,
        period_end: to,
        approved_minutes: l.hours.approvedMinutes,
        pending_records: l.hours.pendingRecords,
        hourly_rate: l.staff.hourly_rate,
        estimated_salary: l.estimatedSalary,
        approval_status: "draft",
        generated_by: actor.user_id,
        generated_at: at,
      }));
      await repos.payroll.createMany(rows);
      await auditAdmin(repos, { entity_type: "payroll", entity_id: `${from}..${to}`, action: "generate", old: null, new: { rows: rows.length }, by: actor.user_id });
      return rows;
    },

    async history(actor: Actor) {
      assertCan(actor, "payroll:view");
      return (await repos.payroll.list()).sort((a, b) => b.generated_at.localeCompare(a.generated_at));
    },
  };
}
