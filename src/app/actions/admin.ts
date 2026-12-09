"use server";

import { refresh } from "next/cache";
import { requireActor, runAction, services } from "@/lib/session";
import { getT } from "@/lib/i18n/server";

const formObj = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

export async function createStaffAction(_prev: unknown, form: FormData) {
  let linked = false;
  const res = await runAction("create_staff", async () => {
    const actor = await requireActor("staff:manage");
    const s = await services(actor).staff.create(actor, formObj(form));
    linked = s.linkedExistingLogin;
    return s.staff_id;
  }, "Đã tạo nhân sự và tài khoản. Hãy đưa tên đăng nhập và mật khẩu tạm trực tiếp cho họ.");
  if (res.ok && linked)
    res.message = (await getT())("Đã thêm nhân sự. Người này đã có tài khoản ở trường khác nên đăng nhập bằng e-mail và mật khẩu hiện tại của họ.");
  return res;
}

export async function updateStaffAction(id: string, _prev: unknown, form: FormData) {
  return runAction("update_staff", async () => {
    const actor = await requireActor("staff:manage");
    await services(actor).staff.update(actor, id, formObj(form), String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, "Đã lưu.");
}

export async function setStaffActiveAction(id: string, active: boolean, _prev: unknown, form: FormData) {
  return runAction("set_staff_active", async () => {
    const actor = await requireActor("staff:manage");
    await services(actor).staff.setActive(actor, id, active, String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, active ? "Đã kích hoạt lại nhân sự." : "Đã cho nghỉ việc. Lịch sử vẫn được giữ.");
}

export async function adminResetPasswordAction(id: string, _prev: unknown, form: FormData) {
  return runAction("admin_reset_password", async () => {
    const actor = await requireActor("staff:manage");
    await services(actor).staff.adminResetPassword(actor, id, String(form.get("password") ?? ""));
  }, "Đã đặt mật khẩu tạm. Họ sẽ phải đổi khi đăng nhập.");
}

export async function saveStudentAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_student", async () => {
    const actor = await requireActor("students:manage");
    const svc = services(actor).students;
    const s = id ? await svc.update(actor, id, formObj(form)) : await svc.create(actor, formObj(form));
    refresh();
    return s.student_id;
  }, "Đã lưu học sinh.");
}

export async function saveClassAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_class", async () => {
    const actor = await requireActor("students:manage");
    await services(actor).students.saveClass(actor, id, formObj(form));
    refresh();
  }, "Đã lưu lớp.");
}

export async function saveSettingsAction(_prev: unknown, form: FormData) {
  return runAction("save_settings", async () => {
    const actor = await requireActor("settings:manage");
    const data = formObj(form);
    data.auto_approve_verified = form.get("auto_approve_verified") === "on" ? "true" : "false";
    await services(actor).settings.update(actor, data, String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, "Đã lưu cài đặt.");
}

export async function generatePayrollAction(_prev: unknown, form: FormData) {
  return runAction("generate_payroll", async () => {
    const actor = await requireActor("payroll:view");
    const rows = await services(actor).payroll.generate(actor, String(form.get("from") ?? ""), String(form.get("to") ?? ""));
    refresh();
    return rows.length;
  }, "Đã lưu bảng lương vào sheet Payroll_Summary.");
}

export async function saveStudentAttendanceAction(payload: unknown) {
  return runAction("save_student_attendance", async () => {
    const actor = await requireActor("student_attendance:take");
    const res = await services(actor).studentAttendance.save(actor, payload);
    refresh();
    return res;
  }, "Đã lưu điểm danh.");
}

export async function generateInvoicesAction(month: string) {
  return runAction("generate_invoices", async () => {
    const actor = await requireActor("billing:manage");
    const res = await services(actor).billing.generate(actor, month);
    refresh();
    return res;
  });
}

export async function editInvoiceAction(id: string, _prev: unknown, form: FormData) {
  return runAction("edit_invoice", async () => {
    const actor = await requireActor("billing:manage");
    await services(actor).billing.edit(actor, id, formObj(form));
    refresh();
  }, "Đã cập nhật hóa đơn.");
}

export async function setInvoicePaidAction(id: string, paid: boolean) {
  return runAction("set_invoice_paid", async () => {
    const actor = await requireActor("billing:manage");
    await services(actor).billing.setPaid(actor, id, paid);
    refresh();
  }, paid ? "Đã đánh dấu đã đóng." : "Đã chuyển về chưa đóng.");
}
