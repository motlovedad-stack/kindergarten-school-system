"use client";

import Link from "next/link";
import { useActionState } from "react";
import { forgotPasswordAction } from "@/app/actions/auth";
import { Alert, Button, Card, Field } from "@/components/ui";

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(forgotPasswordAction, null);
  return (
    <Card className="p-6">
      <h1 className="mb-1 text-xl font-bold text-slate-900">Reset your password</h1>
      <p className="mb-5 text-sm text-slate-500">Enter your username or e-mail. We&apos;ll e-mail you a reset link.</p>
      {state?.ok ? (
        <Alert tone="green">{state.message}</Alert>
      ) : (
        <form action={action} className="space-y-4">
          {state && !state.ok && <Alert>{state.error}</Alert>}
          <Field label="Username or e-mail" name="identifier">
            <input id="identifier" name="identifier" className="field" autoCapitalize="none" required maxLength={200} />
          </Field>
          <Button type="submit" disabled={pending} className="w-full">{pending ? "Sending…" : "Send reset link"}</Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="font-medium text-brand-700 hover:underline">Back to sign in</Link>
      </p>
    </Card>
  );
}
