"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authServices, getSessionState, rememberSchool, rememberedSchool, requireActor, runAction, services, type ActionResult } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { ensureDemoData } from "@/lib/demo-seed";
import { getT } from "@/lib/i18n/server";

async function clientKey() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
}

export async function loginAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await ensureDemoData();
  const identifier = String(form.get("identifier") ?? "");
  const password = String(form.get("password") ?? "");
  const res = await authServices().account.login(identifier, password, await clientKey(), await rememberedSchool());
  if (!res.ok) return { ok: false, error: (await getT())(res.error) };
  await rememberSchool(res.schoolId);
  if (res.mustChangePassword) redirect("/account/password?required=1");
  if (res.schoolCount > 1) redirect("/choose-school");
  redirect(isAdminRole(res.role) ? "/admin" : "/me");
}

/** School picker: only a school the person really works in (an active account there) can be chosen. */
export async function chooseSchoolAction(form: FormData) {
  const s = await getSessionState();
  if (s.status !== "ok") redirect("/login");
  const schoolId = String(form.get("school_id") ?? "");
  if (!s.schools.some((x) => x.school_id === schoolId)) redirect("/choose-school");
  await rememberSchool(schoolId);
  redirect("/");
}

export async function logoutAction() {
  await authServices().auth.signOut();
  redirect("/login?signed_out=1");
}

export async function forgotPasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const identifier = String(form.get("identifier") ?? "").slice(0, 200);
  return runAction(
    "forgot_password",
    () => authServices().account.requestPasswordReset(identifier),
    "Nếu tài khoản có e-mail đã đăng ký, chúng tôi đã gửi liên kết đặt lại mật khẩu. Nhân sự không có e-mail vui lòng nhờ quản trị viên đặt lại mật khẩu.",
  );
}

export async function resetPasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const token = String(form.get("token") ?? "");
  const res = await runAction("reset_password", () =>
    authServices().account.completePasswordReset(token, String(form.get("password") ?? ""), String(form.get("confirm") ?? "")),
  );
  if (res.ok) redirect("/login?reset=1");
  return res;
}

export async function changePasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const res = await runAction("change_password", async () => {
    const actor = await requireActor();
    await services(actor).account.changePassword(actor, String(form.get("current") ?? ""), String(form.get("password") ?? ""), String(form.get("confirm") ?? ""));
    return actor.role;
  }, "Đã đổi mật khẩu.");
  if (res.ok && form.get("required") === "1") {
    const s = await getSessionState();
    redirect(s.status === "ok" && isAdminRole(s.actor.role) ? "/admin" : "/me");
  }
  return res;
}
