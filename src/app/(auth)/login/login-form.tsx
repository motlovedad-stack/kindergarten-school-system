"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginAction } from "@/app/actions/auth";
import { Alert, Button, Card, Field } from "@/components/ui";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <Card className="p-6">
      <h1 className="mb-1 text-xl font-bold text-slate-900">Đăng nhập</h1>
      <p className="mb-5 text-sm text-slate-500">Dùng tên đăng nhập hoặc địa chỉ e-mail.</p>
      <form action={action} className="space-y-4">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <Field label="Tên đăng nhập hoặc e-mail" name="identifier">
          <input id="identifier" name="identifier" className="field" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={200} />
        </Field>
        <Field label="Mật khẩu" name="password">
          <input id="password" name="password" type="password" className="field" autoComplete="current-password" required maxLength={128} />
        </Field>
        <Button type="submit" disabled={pending} className="w-full py-3 text-base">
          {pending ? "Đang đăng nhập…" : "Đăng nhập"}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm">
        <Link href="/forgot-password" className="font-medium text-brand-700 hover:underline">Quên mật khẩu?</Link>
      </p>
    </Card>
  );
}
