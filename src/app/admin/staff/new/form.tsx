"use client";

import { useActionState } from "react";
import Link from "next/link";
import { createStaffAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import { StaffFields } from "../staff-fields";

export function NewStaffForm({ canPrincipal }: { canPrincipal: boolean }) {
  const [state, action, pending] = useActionState(createStaffAction, null);
  if (state?.ok)
    return (
      <Card className="max-w-2xl space-y-3 p-5">
        <Alert tone="green">{state.message}</Alert>
        <div className="flex gap-3">
          <Link className="font-medium text-brand-700" href={`/admin/staff/${state.data}`}>Open profile</Link>
          <button type="button" className="font-medium text-brand-700" onClick={() => window.location.reload()}>Add another</button>
        </div>
      </Card>
    );
  const fields = state && !state.ok ? state.fields : undefined;
  return (
    <Card className="max-w-3xl p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <StaffFields fields={fields} canPrincipal={canPrincipal} />
        <div className="border-t border-slate-100 pt-4">
          <Field label="Temporary password" name="initial_password" error={fields?.initial_password} hint="At least 8 characters with letters and numbers. They must change it at first sign-in.">
            <input id="initial_password" name="initial_password" type="text" autoComplete="off" className="field max-w-sm" required minLength={8} maxLength={128} />
          </Field>
        </div>
        <Button disabled={pending}>{pending ? "Creating…" : "Create staff member"}</Button>
      </form>
    </Card>
  );
}
