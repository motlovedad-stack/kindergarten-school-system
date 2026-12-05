"use client";

import { useActionState } from "react";
import { correctAttendanceAction, reviewAttendanceAction } from "@/app/actions/attendance";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { ApprovalStatus } from "@/lib/domain/types";

export function ReviewForms({ id, status, hasClockOut }: { id: string; status: ApprovalStatus; hasClockOut: boolean }) {
  const [aState, approve, aPending] = useActionState(reviewAttendanceAction.bind(null, id, "approve"), null);
  const [rState, reject, rPending] = useActionState(reviewAttendanceAction.bind(null, id, "reject"), null);
  const state = aState ?? rState;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Review</h2>
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      {!hasClockOut && <Alert tone="amber">No clock-out yet. Use the correction form below to add the finishing time.</Alert>}
      <form action={approve} className="space-y-2">
        <input name="reason" placeholder="Note (optional)" className="field" maxLength={500} />
        <Button disabled={aPending || !hasClockOut || status === "approved"} className="w-full">{status === "approved" ? "Approved" : "Approve"}</Button>
      </form>
      <form action={reject} className="space-y-2 border-t border-slate-100 pt-3">
        <input name="reason" placeholder="Reason for rejecting (required)" className="field" required maxLength={500} />
        <Button variant="danger" disabled={rPending || status === "rejected"} className="w-full">{status === "rejected" ? "Rejected" : "Reject"}</Button>
      </form>
    </Card>
  );
}

export function CorrectionForm({ id, defaults }: { id: string; defaults: { date: string; clockIn: string; clockOut: string; approval: ApprovalStatus; notes: string } }) {
  const [state, action, pending] = useActionState(correctAttendanceAction.bind(null, id), null);
  const fe = state && !state.ok ? state.fields : undefined;
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">Correct this record</h2>
      <p className="mb-3 text-xs text-slate-500">Times are Vietnam time. The original values are kept in the audit trail.</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <Field label="Date" name="date"><input type="date" id="date" name="date" defaultValue={defaults.date} className="field" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clock in" name="clock_in"><input type="time" id="clock_in" name="clock_in" defaultValue={defaults.clockIn} className="field" required /></Field>
          <Field label="Clock out" name="clock_out"><input type="time" id="clock_out" name="clock_out" defaultValue={defaults.clockOut} className="field" /></Field>
        </div>
        <Field label="Approval after correction" name="approval">
          <select id="approval" name="approval" defaultValue={defaults.approval === "rejected" ? "rejected" : "approved"} className="field">
            <option value="approved">Approved</option>
            <option value="pending">Pending</option>
            <option value="rejected">Rejected</option>
          </select>
        </Field>
        <Field label="Notes" name="notes"><textarea id="notes" name="notes" defaultValue={defaults.notes} className="field" rows={2} maxLength={500} /></Field>
        <Field label="Reason for change (required)" name="reason" error={fe?._}>
          <input id="reason" name="reason" className="field" required maxLength={500} placeholder="e.g. Forgot to clock out, confirmed 16:00" />
        </Field>
        <Button disabled={pending} className="w-full">{pending ? "Saving…" : "Save correction"}</Button>
      </form>
    </Card>
  );
}
