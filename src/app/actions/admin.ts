"use server";

import { refresh } from "next/cache";
import { requireActor, runAction, services } from "@/lib/session";

const formObj = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

export async function createStaffAction(_prev: unknown, form: FormData) {
  return runAction("create_staff", async () => {
    const actor = await requireActor("staff:manage");
    const s = await services().staff.create(actor, formObj(form));
    return s.staff_id;
  }, "Staff member and login account created. Share the username and temporary password with them in person.");
}

export async function updateStaffAction(id: string, _prev: unknown, form: FormData) {
  return runAction("update_staff", async () => {
    const actor = await requireActor("staff:manage");
    await services().staff.update(actor, id, formObj(form), String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, "Saved.");
}

export async function setStaffActiveAction(id: string, active: boolean, _prev: unknown, form: FormData) {
  return runAction("set_staff_active", async () => {
    const actor = await requireActor("staff:manage");
    await services().staff.setActive(actor, id, active, String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, active ? "Staff member reactivated." : "Staff member deactivated. Their history is kept.");
}

export async function adminResetPasswordAction(id: string, _prev: unknown, form: FormData) {
  return runAction("admin_reset_password", async () => {
    const actor = await requireActor("staff:manage");
    await services().staff.adminResetPassword(actor, id, String(form.get("password") ?? ""));
  }, "Temporary password set. They will be asked to change it when they sign in.");
}

export async function saveStudentAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_student", async () => {
    const actor = await requireActor("students:manage");
    const svc = services().students;
    const s = id ? await svc.update(actor, id, formObj(form)) : await svc.create(actor, formObj(form));
    refresh();
    return s.student_id;
  }, "Student saved.");
}

export async function saveClassAction(id: string | null, _prev: unknown, form: FormData) {
  return runAction("save_class", async () => {
    const actor = await requireActor("students:manage");
    await services().students.saveClass(actor, id, formObj(form));
    refresh();
  }, "Class saved.");
}

export async function saveSettingsAction(_prev: unknown, form: FormData) {
  return runAction("save_settings", async () => {
    const actor = await requireActor("settings:manage");
    const data = formObj(form);
    data.auto_approve_verified = form.get("auto_approve_verified") === "on" ? "true" : "false";
    await services().settings.update(actor, data, String(form.get("reason") ?? "").slice(0, 500));
    refresh();
  }, "Settings saved.");
}

export async function generatePayrollAction(_prev: unknown, form: FormData) {
  return runAction("generate_payroll", async () => {
    const actor = await requireActor("payroll:view");
    const rows = await services().payroll.generate(actor, String(form.get("from") ?? ""), String(form.get("to") ?? ""));
    refresh();
    return rows.length;
  }, "Payroll summary saved to the Payroll_Summary sheet.");
}
