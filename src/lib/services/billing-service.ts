import type { Repositories } from "../repositories/types";
import type { Actor, Invoice, SchoolClass, SchoolSettings, Student } from "../domain/types";
import type { InvoiceLine } from "../domain/courses";
import { buildInvoice, computeTotals, excusedDaysByStudent, parentMessage, paymentConfigured, paymentQr, prevMonth, transferMemo } from "../domain/billing";
import {
  LOW_PACKAGE_LESSONS, chargeLine, latestLessonMarks, linesTotal, liveLines, monthlyRunLines, packageBalance,
  type LineDraft, type PackageBalance,
} from "../domain/course-fees";
import { schoolDate } from "../domain/time";
import { ID_PREFIX, newId } from "../domain/ids";
import { ConflictError, ValidationError } from "../errors";
import { NotFoundError } from "../repositories/driver";
import { invoiceEditSchema, monthSchema, parse } from "../validation/schemas";
import { assertCan, diff, withLock } from "./util";
import { auditAdmin } from "./audit";
import { log } from "../logger";

/** A course-only student has no kindergarten class: the invoice keeps class_id "" and only course lines. */
function courseOnlyInvoice(id: string, student: Student, month: string, now: string): Invoice {
  return {
    id, student_id: student.student_id, class_id: "", billing_month: month,
    tuition_fee: 0, meal_days_standard: 0, meal_fee_per_day: 0, meal_fee_total: 0, prev_month_excused_days: 0, meal_deduction_amount: 0,
    other_fee: 0, other_fee_note: "", total_amount: 0, status: "unpaid", paid_at: "", created_at: now, updated_at: now,
  };
}

/** Invoice total = the kindergarten part (tuition, meals, other fees) + the course lines. */
function totalWithLines(i: Invoice, lines: Pick<InvoiceLine, "amount">[]): number {
  return computeTotals(i).total_amount + linesTotal(lines);
}

function toLine(d: LineDraft, invoiceId: string, now: Date): InvoiceLine {
  return { ...d, line_id: newId(ID_PREFIX.invoiceLine, now.getTime()), invoice_id: invoiceId, created_at: now.toISOString() };
}

export function billingService(repos: Repositories) {
  /** Course lines. A school that never used courses has none; a failed read must not break kindergarten billing. */
  async function allLines(fresh = false): Promise<InvoiceLine[]> {
    try {
      return await repos.invoiceLines.list(fresh ? { fresh: true } : undefined);
    } catch (e) {
      log.warn("billing.invoice_lines_unavailable", { error: e instanceof Error ? e.message : String(e) });
      return [];
    }
  }

  function assertCourses(settings: SchoolSettings) {
    if (!settings.courses_enabled) throw new ValidationError("Trường chưa bật khóa học. Bật trong Cài đặt.");
  }

  /** What course fees need: enrollments, courses, lessons, lesson marks and the lines already billed. */
  async function courseData() {
    const [enrollments, courses, sessions, attendance, lines, invoices] = await Promise.all([
      repos.enrollments.list(), repos.courses.list(), repos.classSessions.list(), repos.studentAttendance.list(), allLines(true), repos.invoices.list({ fresh: true }),
    ]);
    return {
      enrollments,
      courses: new Map(courses.map((c) => [c.course_id, c])),
      sessions: new Map(sessions.map((x) => [x.session_id, x])),
      marks: latestLessonMarks(attendance),
      lines: liveLines(lines, invoices),
      invoices,
    };
  }

  /** Lesson balance of each package enrollment (bought minus used). */
  function balances(data: Awaited<ReturnType<typeof courseData>>, classes: Map<string, SchoolClass>, settings: SchoolSettings) {
    const out = new Map<string, PackageBalance>();
    for (const e of data.enrollments) {
      const cls = classes.get(e.class_id);
      const course = cls ? data.courses.get(cls.course_id ?? "") : undefined;
      if (course?.fee_plan !== "package") continue;
      out.set(e.enrollment_id, packageBalance({ enrollment: e, lines: data.lines, marks: data.marks, sessions: data.sessions, unexcusedUsesLesson: settings.unexcused_uses_session }));
    }
    return out;
  }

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
      const [invoices, students, classes, settings, lines] = await Promise.all([repos.invoices.list(), repos.students.list(), repos.classes.list(), repos.settings.get(), allLines()]);
      const st = new Map(students.map((s) => [s.student_id, s]));
      const cl = new Map(classes.map((c) => [c.class_id, c]));
      const linesOf = new Map<string, InvoiceLine[]>();
      for (const l of lines) linesOf.set(l.invoice_id, [...(linesOf.get(l.invoice_id) ?? []), l]);
      for (const ls of linesOf.values()) ls.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.line_id.localeCompare(b.line_id));
      // A course class filter finds invoices through their lines' enrollments.
      const enrollmentClass = new Map<string, string>();
      if (f.classId && lines.length) for (const e of await repos.enrollments.list()) enrollmentClass.set(e.enrollment_id, e.class_id);
      let rows = canonical(invoices).filter((i) => i.billing_month === month);
      if (f.classId) rows = rows.filter((i) => i.class_id === f.classId || (linesOf.get(i.id) ?? []).some((l) => enrollmentClass.get(l.enrollment_id) === f.classId));
      if (f.status === "paid" || f.status === "unpaid") rows = rows.filter((i) => i.status === f.status);
      const items = rows
        .map((i) => {
          const student = st.get(i.student_id);
          const cls = cl.get(i.class_id);
          const studentName = student?.full_name ?? i.student_id;
          const invoiceLines = linesOf.get(i.id) ?? [];
          // A course-only invoice has no kindergarten class: it is named after its course classes.
          const className = cls?.class_name ?? [...new Set(invoiceLines.map((l) => l.description))].join(", ");
          const memo = transferMemo(i.billing_month, studentName, cls?.class_name ?? invoiceLines[0]?.description ?? "");
          const qr = paymentQr(settings, i.total_amount, memo);
          // The center's own QR is one picture for everybody: it is sent once (ownQrImage below), not per invoice.
          const qrUrl = qr?.kind === "vietqr" ? qr.url : null;
          const message = parentMessage(i, studentName, className, settings, !!qr, invoiceLines);
          return { invoice: i, studentName, className, parentPhone: student?.parent_phone ?? "", memo, qrUrl, message, lines: invoiceLines };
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
     * Idempotent: existing invoices (paid or unpaid) are never duplicated.
     * With courses on, it also adds each student's monthly and per-lesson course lines: to the new invoice, or to an
     * unpaid one that does not have them yet. A paid invoice is never changed. A student with no kindergarten class
     * gets an invoice when they have course lines.
     */
    async generate(actor: Actor, rawMonth: string, now = new Date()) {
      assertCan(actor, "billing:manage");
      const month = parse(monthSchema, rawMonth);
      return withLock(`billing:${month}`, async () => {
        const [students, classes, settings, attendance, invoices] = await Promise.all([
          repos.students.list(), repos.classes.list(), repos.settings.get(), repos.studentAttendance.list(), repos.invoices.list({ fresh: true }),
        ]);
        const monthInvoices = canonical(invoices).filter((i) => i.billing_month === month);
        const existingBy = new Map(monthInvoices.map((i) => [i.student_id, i]));
        const existing = new Set(existingBy.keys());
        const excused = excusedDaysByStudent(attendance, prevMonth(month));
        const cl = new Map(classes.map((c) => [c.class_id, c]));
        const ts = now.toISOString();
        const created: Invoice[] = [];
        const skippedNoClass: string[] = [];

        // Course lines (docs/COURSES.md, step 4). With courses off nothing below runs and billing is as before.
        const course = settings.courses_enabled ? await courseData() : null;
        const newLines: InvoiceLine[] = [];
        const touched = new Set<string>(); // existing invoices that got lines
        let skippedPaid = 0;
        const wantedFor = (studentId: string): LineDraft[] =>
          course ? monthlyRunLines({ month, studentId, enrollments: course.enrollments, classes: cl, courses: course.courses, sessions: course.sessions, marks: course.marks, unexcusedUsesLesson: settings.unexcused_uses_session }) : [];

        for (const s of students.filter((x) => x.status === "active")) {
          const wanted = wantedFor(s.student_id);
          const inv = existingBy.get(s.student_id);
          if (inv) {
            const have = new Set(course?.lines.filter((l) => l.invoice_id === inv.id).map((l) => l.enrollment_id) ?? []);
            const missing = wanted.filter((w) => !have.has(w.enrollment_id));
            if (!missing.length) continue;
            if (inv.status === "paid") {
              skippedPaid++;
              continue;
            }
            for (const d of missing) newLines.push(toLine(d, inv.id, now));
            touched.add(inv.id);
            continue;
          }
          const cls = cl.get(s.class_id);
          // A course class is not a kindergarten class: its fees come as lines.
          const homeroom = cls && (!course || cls.kind !== "course") ? cls : undefined;
          let invoice: Invoice;
          if (homeroom) invoice = buildInvoice({ id: newId("INV", now.getTime()), student: s, cls: homeroom, month, settings, excusedDays: excused.get(s.student_id) ?? 0, now: ts });
          else if (wanted.length) invoice = courseOnlyInvoice(newId("INV", now.getTime()), s, month, ts);
          else {
            skippedNoClass.push(s.full_name);
            continue;
          }
          const mine = wanted.map((d) => toLine(d, invoice.id, now));
          newLines.push(...mine);
          created.push({ ...invoice, total_amount: totalWithLines(invoice, mine) });
        }
        await repos.invoices.createMany(created);
        if (newLines.length) await repos.invoiceLines.createMany(newLines);
        for (const id of touched) {
          const inv = monthInvoices.find((i) => i.id === id)!;
          const lines = [...(course?.lines ?? []), ...newLines].filter((l) => l.invoice_id === id);
          await repos.invoices.update(id, { total_amount: totalWithLines(inv, lines), updated_at: ts });
        }

        // Write-then-verify against another server instance racing the same month.
        if (created.length) {
          const after = (await repos.invoices.list({ fresh: true })).filter((i) => i.billing_month === month && i.status !== "void");
          const keep = new Set(canonical(after).map((i) => i.id));
          for (const dup of after.filter((i) => !keep.has(i.id) && created.some((c) => c.id === i.id))) {
            await repos.invoices.update(dup.id, { status: "void", updated_at: new Date().toISOString() });
            log.warn("billing.duplicate_voided", { id: dup.id });
          }
        }
        const linesAdded = newLines.length;
        if (created.length || linesAdded)
          await auditAdmin(repos, { entity_type: "invoice", entity_id: month, action: "generate", old: null, new: { created: created.length, skipped_existing: existing.size, ...(course ? { lines_added: linesAdded, skipped_paid: skippedPaid } : {}) }, by: actor.user_id });
        log.info("billing.generated", { month, created: created.length, lines: linesAdded });
        return { created: created.length, skippedExisting: existing.size, skippedNoClass, ...(course ? { linesAdded, skippedPaid } : {}) };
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
      // Course lines are not edited here; they stay in the total.
      const courseLines = (await allLines(true)).filter((l) => l.invoice_id === id);
      const total_amount = totals.total_amount + linesTotal(courseLines);
      if (total_amount < 0) throw new ValidationError("Tổng phải thu không được âm.");
      const updated = await repos.invoices.update(id, { ...base, ...totals, total_amount, other_fee_note: input.other_fee_note, updated_at: new Date().toISOString() });
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "invoice", entity_id: id, action: "edit", old: d.old, new: d.new, by: actor.user_id, reason: input.reason });
      return updated;
    },

    /**
     * A course fee billed from the student's row in the class: the per-course fee (once), a package of lessons, or a
     * free make-up lesson (amount 0, one lesson). It goes on the student's invoice for this month, which is created
     * the way the monthly run would if there is none. A paid invoice only takes a free lesson.
     */
    async chargeEnrollment(actor: Actor, enrollmentId: string, kind: "fee" | "free", now = new Date()) {
      assertCan(actor, "billing:manage");
      const settings = await repos.settings.get();
      assertCourses(settings);
      const enrollment = await repos.enrollments.findById(enrollmentId);
      if (!enrollment) throw new NotFoundError("Ghi danh");
      const cls = await repos.classes.findById(enrollment.class_id);
      const course = cls?.course_id ? await repos.courses.findById(cls.course_id) : undefined;
      if (!cls || !course) throw new NotFoundError("Khóa học");
      if (kind === "free" && course.fee_plan !== "package") throw new ValidationError("Chỉ khóa học theo gói mới tặng buổi học bù.");
      if (kind === "fee" && course.fee_plan !== "per_course" && course.fee_plan !== "package")
        throw new ValidationError("Học phí của khóa này được tính khi tạo bảng thu phí hằng tháng.");
      const month = schoolDate(now, settings.time_zone).slice(0, 7);
      return withLock(`billing:${month}`, async () => {
        const data = await courseData();
        if (kind === "fee" && course.fee_plan === "per_course" && data.lines.some((l) => l.enrollment_id === enrollmentId))
          throw new ConflictError("Học phí khóa này đã được tính cho học sinh.");
        const student = await repos.students.findById(enrollment.student_id);
        if (!student) throw new NotFoundError("Học sinh");
        const ts = now.toISOString();
        let invoice = canonical(data.invoices).find((i) => i.student_id === student.student_id && i.billing_month === month);
        const draft = chargeLine(kind, enrollment, cls, course);
        if (invoice?.status === "paid" && draft.amount !== 0)
          throw new ConflictError("Hóa đơn tháng này đã đóng. Hãy chuyển về \"Chưa đóng\" trước khi thêm phí.");
        if (!invoice) {
          const homeroom = (await repos.classes.findById(student.class_id)) as SchoolClass | undefined;
          const excused = excusedDaysByStudent(await repos.studentAttendance.list(), prevMonth(month));
          invoice = homeroom && homeroom.kind !== "course"
            ? buildInvoice({ id: newId("INV", now.getTime()), student, cls: homeroom, month, settings, excusedDays: excused.get(student.student_id) ?? 0, now: ts })
            : courseOnlyInvoice(newId("INV", now.getTime()), student, month, ts);
          await repos.invoices.create(invoice);
        }
        const line = toLine(draft, invoice.id, now);
        await repos.invoiceLines.create(line);
        const all = [...data.lines.filter((l) => l.invoice_id === invoice.id), line];
        const updated = await repos.invoices.update(invoice.id, { total_amount: totalWithLines(invoice, all), updated_at: ts });
        await auditAdmin(repos, {
          entity_type: "invoice", entity_id: invoice.id, action: kind === "free" ? "free_lesson" : "course_fee", old: null,
          new: { enrollment_id: enrollmentId, amount: line.amount, sessions: line.sessions }, by: actor.user_id,
        });
        return { invoice: updated, line };
      });
    },

    /** For a class page: whether each per-course enrollment was billed, and each package enrollment's lessons left. */
    async enrollmentFees(actor: Actor, classId: string) {
      assertCan(actor, "billing:manage");
      const settings = await repos.settings.get();
      if (!settings.courses_enabled) return new Map<string, { billed: boolean; balance: PackageBalance | null }>();
      const [data, classes] = await Promise.all([courseData(), repos.classes.list()]);
      const cl = new Map(classes.map((c) => [c.class_id, c]));
      const bal = balances(data, cl, settings);
      const out = new Map<string, { billed: boolean; balance: PackageBalance | null }>();
      for (const e of data.enrollments.filter((x) => x.class_id === classId))
        out.set(e.enrollment_id, { billed: data.lines.some((l) => l.enrollment_id === e.enrollment_id), balance: bal.get(e.enrollment_id) ?? null });
      return out;
    },

    /** Active package students with LOW_PACKAGE_LESSONS lessons left or fewer, fewest first. */
    async lowPackages(actor: Actor) {
      assertCan(actor, "billing:manage");
      const settings = await repos.settings.get();
      if (!settings.courses_enabled) return [];
      const [data, classes, students] = await Promise.all([courseData(), repos.classes.list(), repos.students.list()]);
      const cl = new Map(classes.map((c) => [c.class_id, c]));
      const st = new Map(students.map((x) => [x.student_id, x]));
      const bal = balances(data, cl, settings);
      return data.enrollments
        .filter((e) => e.status === "active" && (bal.get(e.enrollment_id)?.left ?? Infinity) <= LOW_PACKAGE_LESSONS)
        .map((e) => ({ enrollment: e, studentName: st.get(e.student_id)?.full_name ?? e.student_id, className: cl.get(e.class_id)?.class_name ?? "", balance: bal.get(e.enrollment_id)! }))
        .sort((a, b) => a.balance.left - b.balance.left || a.studentName.localeCompare(b.studentName, "vi"));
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
