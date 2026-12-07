"use client";

import { useActionState } from "react";
import { changePasswordAction } from "@/app/actions/auth";
import { Alert, Button, Field } from "@/components/ui";

export function ChangePasswordForm({ required }: { required: boolean }) {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="space-y-4">
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      <input type="hidden" name="required" value={required ? "1" : "0"} />
      <Field label="Mật khẩu hiện tại" name="current">
        <input id="current" name="current" type="password" className="field" autoComplete="current-password" required maxLength={128} />
      </Field>
      <Field label="Mật khẩu mới" name="password" hint="Ít nhất 8 ký tự, gồm cả chữ và số.">
        <input id="password" name="password" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
      </Field>
      <Field label="Nhập lại mật khẩu mới" name="confirm">
        <input id="confirm" name="confirm" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Đang lưu…" : "Đổi mật khẩu"}</Button>
    </form>
  );
}
