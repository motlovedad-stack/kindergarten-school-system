"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { resetPasswordAction } from "@/app/actions/auth";
import { Alert, Button, Card, Field } from "@/components/ui";

export function ResetForm({ token }: { token: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  return (
    <Card className="p-6">
      <h1 className="mb-4 text-xl font-bold text-slate-900">{t("Đặt mật khẩu mới")}</h1>
      <form action={action} className="space-y-4">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <input type="hidden" name="token" value={token} />
        <Field label={t("Mật khẩu mới")} name="password" hint={t("Ít nhất 8 ký tự, gồm cả chữ và số.")}>
          <input id="password" name="password" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Field label={t("Nhập lại mật khẩu mới")} name="confirm">
          <input id="confirm" name="confirm" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Button type="submit" disabled={pending} className="w-full">{pending ? t("Đang lưu…") : t("Lưu mật khẩu")}</Button>
      </form>
    </Card>
  );
}
