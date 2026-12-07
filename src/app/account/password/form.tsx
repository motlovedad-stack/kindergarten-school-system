"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { changePasswordAction } from "@/app/actions/auth";
import { Alert, Button, Field } from "@/components/ui";

export function ChangePasswordForm({ required }: { required: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      <input type="hidden" name="required" value={required ? "1" : "0"} />
      <Field label={t("Mật khẩu hiện tại")} name="current">
        <input id="current" name="current" type="password" className="field" autoComplete="current-password" required maxLength={128} />
      </Field>
      <Field label={t("Mật khẩu mới")} name="password" hint={t("Ít nhất 8 ký tự, gồm cả chữ và số.")}>
        <input id="password" name="password" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
      </Field>
      <Field label={t("Nhập lại mật khẩu mới")} name="confirm">
        <input id="confirm" name="confirm" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? t("Đang lưu…") : t("Đổi mật khẩu")}</Button>
    </form>
  );
}
