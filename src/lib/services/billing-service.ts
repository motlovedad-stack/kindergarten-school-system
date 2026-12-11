import type { Repositories } from "../repositories/types";
import type { Actor, Invoice } from "../domain/types";
import { buildInvoice, computeTotals, excusedDaysByStudent, parentMessage, paymentConfigured, paymentQr, prevMonth, transferMemo } from "../domain/billing";
import { newId } from "../domain/ids";
import { ConflictError, ValidationError } from "../errors";
import { NotFoundError } from "../repositories/driver";
import { invoiceEditSchema, monthSchema, parse } from "../validation/schemas";
import { assertCan, diff, withLock } from "./util";
import { auditAdmin } from "./audit";
import { log } from "../logger";

export function billingService(repos: Repositories) {
  /** Hides voided duplicates; if two live invoices exist for one (student, month), the earliest wins. */
  function canonical(invoices: Invoice[]): Invoice[] {
    const map = new Map<string, Invoice>();
    for (const i of invoices) {
      if (i.status === "void") continue;
      const k = `${i.student_id}|${i.billing_month}`;
      const cur = map.get(k);
      if (!cur || i.created_at < cur.created_at || (i.created_at === cur.created_at && i.id < cur.id)) map.set(k, i);
    }
    return [...map.values()];
  }

  return {
    async list(actor: Actor, f: { month: string; classId?: string; status?: string }) {
      assertCan(actor, "billing:manage");
      const month = parse(monthSchema, f.month);
      const [invoices, students, classes, settings] = await Promise.all([repos.invoices.list(), repos.students.list(), repos.classes.list(), repos.settings.get()]);
      const st = new Map(students.map((s) => [s.student_id, s]));
      const cl = new Map(classes.map((c) => [c.class_id, c]));
      let rows = canonical(invoices).filter((i) => i.billing_month === month);
      if (f.classId) rows = rows.filter((i) => i.class_id === f.classId);
      if (f.status === "paid" || f.status === "unpaid") rows = rows.filter((i) => i.status === f.status);
      const items = rows
        .map((i) => {
          const student = st.get(i.student_id);
          const cls = cl.get(i.class_id);
          const studentName = student?.full_name ?? i.student_id;
          const className = cls?.class_name ?? "";
          const memo = transferMemo(i.billing_month, studentName, className);
          const qr = paymentQr(settings, i.total_amount, memo);
          // The center's own QR is one picture for everybody: it is sent once (ownQrImage below), not per invoice.
          const qrUrl = qr?.kind === "vietqr" ? qr.url : null;
          const message = parentMessage(i, studentName, className, settings, !!qr);
          return { invoice: i, studentName, className, parentPhone: student?.parent_phone ?? "", memo, qrUrl, message };
        })
        .sort((a, b) => a.className.localeCompare(b.className, "vi") || a.studentName.localeCompare(b.studentName, "vi"));
      const all = canonical(invoices).filter((i) => i.billing_month === month);
      const totals = {
        due: all.reduce((s, i) => s + i.total_amount, 0),
        paid: all.filter((i) => i.status === "paid").reduce((s, i) => s + i.total_amount, 0),
        paidCount: all.filter((i) => i.status === "paid").length,
        unpaidCount: all.filter((i) => i.status === "unpaid").length,
        count: all.length,
      };
      const activeStudents = students.filter((s) => s.status === "active");
      const missing = activeStudents.filter((s) => !all.some((i) => i.student_id === s.student_id)).length;
      return {
        month,
        items,
        totals: { ...totals, outstanding: totals.due - totals.paid },
        missing,
        bankConfigured: paymentConfigured(settings),
        paymentMethod: settings.payment_method,
        ownQrImage: settings.payment_method === "own_qr" ? settings.payment_qr_image : "",
        paymentInstructions: settings.payment_instructions,
        currency: settings.currency,
        classes,
      };
    },

    /**
     * Creates invoices for every active student who has none for the month.
     * Idempotent: existing invoices (paid or unpaid) are never changed or duplicated.
     */
    async generate(actor: Actor, rawMonth: string, now = new Date()) {
      assertCan(actor, "billing:manage");
      const month = parse(monthSchema, rawMonth);
      return withLock(`billing:${month}`, async () => {
        const [students, classes, settings, attendance, invoices] = await Promise.all([
          repos.students.list(), repos.classes.list(), repos.settings.get(), repos.studentAttendance.list(), repos.invoices.list({ fresh: true }),
        ]);
        const existing = new Set(canonical(invoices).filter((i) => i.billing_month === month).map((i) => i.student_id));
        const excused = excusedDaysByStudent(attendance, prevMonth(month));
        const cl = new Map(classes.map((c) => [c.class_id, c]));
        const ts = now.toISOString();
        const created: Invoice[] = [];
        const skippedNoClass: string[] = [];
        for (const s of students.filter((x) => x.status === "active")) {
          if (existing.has(s.student_id)) continue;
          const cls = cl.get(s.class_id);
          if (!cls) {
            skippedNoClass.push(s.full_name);
            continue;
          }
          created.push(buildInvoice({ id: newId("INV", now.getTime()), student: s, cls, month, settings, excusedDays: excused.get(s.student_id) ?? 0, now: ts }));
        }
        await repos.invoices.createMany(created);

        // Write-then-verify against another server instance racing the same month.
        if (created.length) {
          const after = (await repos.invoices.list({ fresh: true })).filter((i) => i.billing_month === month && i.status !== "void");
          const keep = new Set(canonical(after).map((i) => i.id));
          for (const dup of after.filter((i) => !keep.has(i.id) && created.some((c) => c.id === i.id))) {
            await repos.invoices.update(dup.id, { status: "void", updated_at: new Date().toISOString() });
            log.warn("billing.duplicate_voided", { id: dup.id });
          }
        }
        if (created.length)
          await auditAdmin(repos, { entity_type: "invoice", entity_id: month, action: "generate", old: null, new: { created: created.length, skipped_existing: existing.size }, by: actor.user_id });
        log.info("billing.generated", { month, created: created.length });
        return { created: created.length, skippedExisting: existing.size, skippedNoClass };
      });
    },

    async edit(actor: Actor, id: string, raw: unknown) {
      assertCan(actor, "billing:manage");
      const input = parse(invoiceEditSchema, raw);
      const current = await repos.invoices.findById(id);
      if (!current || current.status === "void") throw new NotFoundError("Hóa đơn");
      if (current.status === "paid") throw new ConflictError("Hóa đơn đã đóng. Hãy chuyển về \"Chưa đóng\" trước khi sửa.");
      const base = { tuition_fee: input.tuition_fee, meal_days_standard: input.meal_days_standard, meal_fee_per_day: current.meal_fee_per_day, prev_month_excused_days: input.prev_month_excused_days, other_fee: input.other_fee };
      const totals = computeTotals(base);
      if (totals.total_amount < 0) throw new ValidationError("Tổng phải thu không được âm.");
      const updated = await repos.invoices.update(id, { ...base, ...totals, other_fee_note: input.other_fee_note, updated_at: new Date().toISOString() });
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "invoice", entity_id: id, action: "edit", old: d.old, new: d.new, by: actor.user_id, reason: input.reason });
      return updated;
    },

    async setPaid(actor: Actor, id: string, paid: boolean, now = new Date()) {
      assertCan(actor, "billing:manage");
      const current = await repos.invoices.findById(id);
      if (!current || current.status === "void") throw new NotFoundError("Hóa đơn");
      const status = paid ? "paid" : "unpaid";
      if (current.status === status) return current;
      const updated = await repos.invoices.update(id, { status, paid_at: paid ? now.toISOString() : "", updated_at: now.toISOString() });
      await auditAdmin(repos, { entity_type: "invoice", entity_id: id, action: paid ? "mark_paid" : "mark_unpaid", old: { status: current.status, paid_at: current.paid_at }, new: { status, paid_at: updated.paid_at }, by: actor.user_id });
      return updated;
    },
  };
}
