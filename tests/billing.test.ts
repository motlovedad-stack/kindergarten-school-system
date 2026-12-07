import { beforeEach, describe, expect, it } from "vitest";
import { billingService } from "@/lib/services/billing-service";
import { studentAttendanceService } from "@/lib/services/student-attendance-service";
import { transferMemo, vietQrUrl, zaloMessage, prevMonth, toTransferText } from "@/lib/domain/billing";
import { DEFAULT_SETTINGS, type SchoolClass, type Student } from "@/lib/domain/types";
import { AuthorizationError, ConflictError, ValidationError } from "@/lib/errors";
import { addStaff, makeRepos } from "./helpers";

type Repos = ReturnType<typeof makeRepos>;

async function setup(repos: Repos, teacherId: string) {
  await repos.settings.save({ ...DEFAULT_SETTINGS, default_meal_days_per_month: 22, bank_bin: "970436", bank_account_no: "0123456789", bank_account_name: "TRUONG MAM NON" });
  const cls: SchoolClass = { class_id: "CLS-A", class_name: "Mầm", age_group: "3-4", assigned_teacher: teacherId, status: "active", default_tuition_fee: 3500000, default_meal_fee_per_day: 35000 };
  const other: SchoolClass = { ...cls, class_id: "CLS-B", class_name: "Chồi", assigned_teacher: "" };
  await repos.classes.create(cls);
  await repos.classes.create(other);
  const mk = (id: string, name: string, o: Partial<Student> = {}): Student => ({
    student_id: id, full_name: name, date_of_birth: "", gender: "", class_id: "CLS-A", parent_name: "", parent_phone: "", parent_email: "",
    emergency_contact_name: "", emergency_contact_phone: "", enrollment_date: "", custom_tuition_fee: null, status: "active", created_at: "", updated_at: "", ...o,
  });
  for (const s of [
    mk("STU-A", "Nguyễn Văn An"),
    mk("STU-B", "Trần Thị Bình", { custom_tuition_fee: 3000000 }),
    mk("STU-C", "Lê Chi", { status: "paused" }),
    mk("STU-D", "Phạm Dũng", { class_id: "CLS-B" }),
  ])
    await repos.students.create(s);
}

describe("student attendance", () => {
  let repos: Repos;
  beforeEach(() => { repos = makeRepos(); });

  it("defaults to present, saves, and upserts one row per student/date", async () => {
    const teacher = await addStaff(repos, "teacher");
    await setup(repos, teacher.staff_id);
    const svc = studentAttendanceService(repos);
    const now = new Date("2026-12-07T02:00:00Z");
    const sheet = await svc.sheet(teacher, undefined, undefined, now);
    expect(sheet.cls?.class_id).toBe("CLS-A");
    expect(sheet.rows.map((r) => r.student.student_id)).toEqual(["STU-A", "STU-B"]); // paused + other class hidden
    expect(sheet.rows.every((r) => r.status === "present" && !r.saved)).toBe(true);
    await svc.save(teacher, { classId: "CLS-A", date: "2026-12-07", entries: [{ studentId: "STU-A", status: "excused_absent", note: "Bé sốt" }, { studentId: "STU-B", status: "present" }] }, now);
    const r2 = await svc.save(teacher, { classId: "CLS-A", date: "2026-12-07", entries: [{ studentId: "STU-A", status: "unexcused_absent" }, { studentId: "STU-B", status: "present" }] }, now);
    expect(r2).toMatchObject({ created: 0, updated: 1 });
    const rows = await repos.studentAttendance.list();
    expect(rows.length).toBe(2);
    expect(rows.find((r) => r.student_id === "STU-A")?.status).toBe("unexcused_absent");
  });

  it("teachers only see and save their own class, not the future or far past", async () => {
    const teacher = await addStaff(repos, "teacher");
    await setup(repos, teacher.staff_id);
    const svc = studentAttendanceService(repos);
    const now = new Date("2026-12-07T02:00:00Z");
    expect((await svc.allowedClasses(teacher)).map((c) => c.class_id)).toEqual(["CLS-A"]);
    await expect(svc.save(teacher, { classId: "CLS-B", date: "2026-12-07", entries: [] }, now)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.save(teacher, { classId: "CLS-A", date: "2026-12-08", entries: [] }, now)).rejects.toBeInstanceOf(ValidationError);
    await expect(svc.save(teacher, { classId: "CLS-A", date: "2026-11-01", entries: [] }, now)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.save(teacher, { classId: "CLS-A", date: "2026-12-07", entries: [{ studentId: "STU-D", status: "present" }] }, now)).rejects.toBeInstanceOf(ValidationError);
    const admin = await addStaff(repos, "admin");
    expect((await svc.allowedClasses(admin)).length).toBe(2);
    await expect(svc.save(admin, { classId: "CLS-A", date: "2026-11-01", entries: [{ studentId: "STU-A", status: "present" }] }, now)).resolves.toBeTruthy();
  });
});

describe("billing", () => {
  let repos: Repos;
  beforeEach(() => { repos = makeRepos(); });

  async function novemberAbsences(adminActor: Awaited<ReturnType<typeof addStaff>>) {
    const att = studentAttendanceService(repos);
    const now = new Date("2026-12-07T02:00:00Z");
    const mark = (date: string, status: "excused_absent" | "unexcused_absent" | "present") =>
      att.save(adminActor, { classId: "CLS-A", date, entries: [{ studentId: "STU-A", status }, { studentId: "STU-B", status: "present" }] }, now);
    await mark("2026-11-03", "excused_absent");
    await mark("2026-11-04", "excused_absent");
    await mark("2026-11-05", "excused_absent");
    await mark("2026-11-06", "unexcused_absent");
    await mark("2026-11-07", "present");
    await mark("2026-12-01", "excused_absent"); // current month: must not count
  }

  it("deducts only excused absences of the previous month (DoD: 3 excused + 1 unexcused => 3 days)", async () => {
    const admin = await addStaff(repos, "admin");
    await setup(repos, "");
    await novemberAbsences(admin);
    const svc = billingService(repos);
    const res = await svc.generate(admin, "2026-12");
    expect(res.created).toBe(3); // A, B, D (C is paused)
    const { items } = await svc.list(admin, { month: "2026-12" });
    const a = items.find((i) => i.invoice.student_id === "STU-A")!.invoice;
    expect(a.prev_month_excused_days).toBe(3);
    expect(a.meal_fee_total).toBe(22 * 35000);
    expect(a.meal_deduction_amount).toBe(3 * 35000);
    expect(a.total_amount).toBe(3500000 + 22 * 35000 - 3 * 35000);
    const b = items.find((i) => i.invoice.student_id === "STU-B")!.invoice;
    expect(b.tuition_fee).toBe(3000000); // custom fee
    expect(b.prev_month_excused_days).toBe(0);
  });

  it("is idempotent and never overwrites paid invoices", async () => {
    const admin = await addStaff(repos, "admin");
    await setup(repos, "");
    const svc = billingService(repos);
    await svc.generate(admin, "2026-12");
    const first = await svc.list(admin, { month: "2026-12" });
    const paidId = first.items[0].invoice.id;
    await svc.setPaid(admin, paidId, true);
    const again = await svc.generate(admin, "2026-12");
    expect(again.created).toBe(0);
    const [r1, r2] = await Promise.all([svc.generate(admin, "2026-12"), svc.generate(admin, "2026-12")]);
    expect(r1.created + r2.created).toBe(0);
    const all = await repos.invoices.list();
    expect(all.length).toBe(3);
    expect(all.find((i) => i.id === paidId)?.status).toBe("paid");
    // A newly enrolled student gets an invoice on the next run; others untouched
    await repos.students.create({ ...(await repos.students.findById("STU-A"))!, student_id: "STU-E", full_name: "Mới" });
    expect((await svc.generate(admin, "2026-12")).created).toBe(1);
  });

  it("edits recompute totals, paid invoices are locked, teachers are blocked", async () => {
    const admin = await addStaff(repos, "admin");
    const teacher = await addStaff(repos, "teacher");
    await setup(repos, teacher.staff_id);
    const svc = billingService(repos);
    await svc.generate(admin, "2026-12");
    const inv = (await svc.list(admin, { month: "2026-12" })).items.find((i) => i.invoice.student_id === "STU-A")!.invoice;
    const edited = await svc.edit(admin, inv.id, { tuition_fee: "3.500.000", meal_days_standard: 20, prev_month_excused_days: 1, other_fee: "200000", other_fee_note: "Đồng phục" });
    expect(edited.total_amount).toBe(3500000 + 20 * 35000 - 35000 + 200000);
    await svc.setPaid(admin, inv.id, true);
    await expect(svc.edit(admin, inv.id, { tuition_fee: 1, meal_days_standard: 1, prev_month_excused_days: 0, other_fee: 0 })).rejects.toBeInstanceOf(ConflictError);
    await expect(svc.list(teacher, { month: "2026-12" })).rejects.toBeInstanceOf(AuthorizationError);
    await expect(svc.generate(teacher, "2026-12")).rejects.toBeInstanceOf(AuthorizationError);
    const totals = (await svc.list(admin, { month: "2026-12" })).totals;
    expect(totals.paidCount).toBe(1);
    expect(totals.outstanding).toBe(totals.due - edited.total_amount);
  });
});

describe("VietQR and Zalo message", () => {
  it("builds the memo without diacritics and within 25 characters", () => {
    expect(toTransferText("Đặng Thị Ánh-Dương")).toBe("DANG THI ANH DUONG");
    expect(transferMemo("2026-12", "An", "Mầm")).toBe("HP T12 AN MAM");
    const long = transferMemo("2026-12", "Nguyễn Hoàng Bảo Ngọc", "Chồi (Rainbows)");
    expect(long.length).toBeLessThanOrEqual(25);
    expect(long.startsWith("HP T12")).toBe(true);
    expect(long).toContain("NGOC");
    expect(prevMonth("2026-01")).toBe("2025-12");
  });
  it("builds the img.vietqr.io URL with amount, memo and account name", () => {
    const url = vietQrUrl({ bank_bin: "970436", bank_account_no: "0123456789", bank_account_name: "TRUONG MAM NON" }, 4165000, "HP T12 AN MAM")!;
    const u = new URL(url);
    expect(u.host).toBe("img.vietqr.io");
    expect(u.pathname).toBe("/image/970436-0123456789-compact2.png");
    expect(u.searchParams.get("amount")).toBe("4165000");
    expect(u.searchParams.get("addInfo")).toBe("HP T12 AN MAM");
    expect(u.searchParams.get("accountName")).toBe("TRUONG MAM NON");
    expect(vietQrUrl({ bank_bin: "", bank_account_no: "", bank_account_name: "" }, 1, "x")).toBeNull();
  });
  it("formats the Zalo text with thousands separators", () => {
    const msg = zaloMessage({ billing_month: "2026-12", tuition_fee: 3500000, meal_days_standard: 22, meal_fee_total: 770000, prev_month_excused_days: 3, meal_deduction_amount: 105000, other_fee: 0, other_fee_note: "", total_amount: 4165000 } as never, "Nguyễn Văn An", "Mầm");
    expect(msg).toContain("Thông báo học phí tháng 12/2026 - Bé Nguyễn Văn An (Lớp Mầm):");
    expect(msg).toContain("- Học phí: 3.500.000đ");
    expect(msg).toContain("(3 ngày): -105.000đ");
    expect(msg).toContain("=> TỔNG CỘNG: 4.165.000đ");
  });
});
