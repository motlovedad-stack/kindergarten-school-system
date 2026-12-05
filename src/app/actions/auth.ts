"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionState, requireActor, runAction, services, type ActionResult } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { ensureDemoData } from "@/lib/demo-seed";

async function clientKey() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
}

export async function loginAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await ensureDemoData();
  const identifier = String(form.get("identifier") ?? "");
  const password = String(form.get("password") ?? "");
  const res = await services().account.login(identifier, password, await clientKey());
  if (!res.ok) return { ok: false, error: res.error };
  if (res.mustChangePassword) redirect("/account/password?required=1");
  redirect(isAdminRole(res.role) ? "/admin" : "/me");
}

export async function logoutAction() {
  await services().auth.signOut();
  redirect("/login?signed_out=1");
}

export async function forgotPasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const identifier = String(form.get("identifier") ?? "").slice(0, 200);
  return runAction(
    "forgot_password",
    () => services().account.requestPasswordReset(identifier),
    "If an account with a registered e-mail exists, we have sent a reset link. Staff without an e-mail address should ask an administrator to reset their password.",
  );
}

export async function resetPasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const token = String(form.get("token") ?? "");
  const res = await runAction("reset_password", () =>
    services().account.completePasswordReset(token, String(form.get("password") ?? ""), String(form.get("confirm") ?? "")),
  );
  if (res.ok) redirect("/login?reset=1");
  return res;
}

export async function changePasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const res = await runAction("change_password", async () => {
    const actor = await requireActor();
    await services().account.changePassword(actor, String(form.get("current") ?? ""), String(form.get("password") ?? ""), String(form.get("confirm") ?? ""));
    return actor.role;
  }, "Your password has been changed.");
  if (res.ok && form.get("required") === "1") {
    const s = await getSessionState();
    redirect(s.status === "ok" && isAdminRole(s.actor.role) ? "/admin" : "/me");
  }
  return res;
}
