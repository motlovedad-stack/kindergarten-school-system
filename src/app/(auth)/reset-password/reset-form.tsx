"use client";

import { useActionState } from "react";
import { resetPasswordAction } from "@/app/actions/auth";
import { Alert, Button, Card, Field } from "@/components/ui";

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, null);
  return (
    <Card className="p-6">
      <h1 className="mb-4 text-xl font-bold text-slate-900">Choose a new password</h1>
      <form action={action} className="space-y-4">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <input type="hidden" name="token" value={token} />
        <Field label="New password" name="password" hint="At least 8 characters, with letters and numbers.">
          <input id="password" name="password" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Field label="Confirm new password" name="confirm">
          <input id="confirm" name="confirm" type="password" className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
        </Field>
        <Button type="submit" disabled={pending} className="w-full">{pending ? "Saving…" : "Save password"}</Button>
      </form>
    </Card>
  );
}
