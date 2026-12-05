"use client";

import { useActionState } from "react";
import { adminResetPasswordAction, setStaffActiveAction, updateStaffAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import { StaffFields } from "../staff-fields";
import type { Staff } from "@/lib/domain/types";

export function EditStaffForm({ id, staff, canPrincipal }: { id: string; staff: Staff; canPrincipal: boolean }) {
  const [state, action, pending] = useActionState(updateStaffAction.bind(null, id), null);
  return (
    <Card className="p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <StaffFields s={staff} fields={state && !state.ok ? state.fields : undefined} canPrincipal={canPrincipal} />
        <Field label="Reason for change (optional, kept in audit log)" name="reason"><input id="reason" name="reason" className="field" maxLength={500} /></Field>
        <Button disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
      </form>
    </Card>
  );
}

export function StatusForm({ id, active }: { id: string; active: boolean }) {
  const [state, action, pending] = useActionState(setStaffActiveAction.bind(null, id, !active), null);
  return (
    <Card className="p-5">
      <h2 className="mb-2 font-semibold">{active ? "Deactivate" : "Reactivate"}</h2>
      <p className="mb-3 text-sm text-slate-500">{active ? "Blocks sign-in and removes them from active lists. Attendance and payroll history are kept." : "Restores sign-in with their existing password."}</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <input name="reason" className="field" placeholder={active ? "Reason (required)" : "Reason (optional)"} required={active} maxLength={500} />
        <Button variant={active ? "danger" : "primary"} disabled={pending} className="w-full">{active ? "Deactivate" : "Reactivate"}</Button>
      </form>
    </Card>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(adminResetPasswordAction.bind(null, id), null);
  return (
    <Card className="p-5">
      <h2 className="mb-2 font-semibold">Set temporary password</h2>
      <p className="mb-3 text-sm text-slate-500">For staff who forgot their password or have no e-mail. They must change it at next sign-in.</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <input name="password" type="text" autoComplete="off" className="field" placeholder="New temporary password" required minLength={8} maxLength={128} />
        <Button variant="secondary" disabled={pending} className="w-full">Set password</Button>
      </form>
    </Card>
  );
}
