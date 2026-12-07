"use client";

import { useT } from "@/components/i18n";
import Link from "next/link";
import { useActionState } from "react";
import { forgotPasswordAction } from "@/app/actions/auth";
import { Alert, Button, Card, Field } from "@/components/ui";

export default function ForgotPasswordPage() {
  const t = useT();
  const [state, action, pending] = useActionState(forgotPasswordAction, null);
  return (
    <Card className="p-6">
      <h1 className="mb-1 text-xl font-bold text-slate-900">{t("Đặt lại mật khẩu")}</h1>
      <p className="mb-5 text-sm text-slate-500">{t("Nhập tên đăng nhập hoặc e-mail. Chúng tôi sẽ gửi liên kết đặt lại mật khẩu qua e-mail.")}</p>
      {state?.ok ? (
        <Alert tone="green">{state.message}</Alert>
      ) : (
        <form action={action} className="space-y-4">
          {state && !state.ok && <Alert>{state.error}</Alert>}
          <Field label={t("Tên đăng nhập hoặc e-mail")} name="identifier">
            <input id="identifier" name="identifier" className="field" autoCapitalize="none" required maxLength={200} />
          </Field>
          <Button type="submit" disabled={pending} className="w-full">{pending ? t("Đang gửi…") : t("Gửi liên kết")}</Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="font-medium text-brand-700 hover:underline">{t("Quay lại đăng nhập")}</Link>
      </p>
    </Card>
  );
}
