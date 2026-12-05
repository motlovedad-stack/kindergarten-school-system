"use client";

import { useActionState } from "react";
import { generatePayrollAction } from "@/app/actions/admin";
import { Button } from "@/components/ui";

export function GenerateButton({ from, to, pending }: { from: string; to: string; pending: number }) {
  const [state, action, busy] = useActionState(generatePayrollAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <Button disabled={busy}>{busy ? "Saving…" : "Save payroll summary"}</Button>
      {pending > 0 && <span className="text-sm text-amber-700">{pending} record(s) still pending. Review them first for accurate pay.</span>}
      {state?.ok && <span className="text-sm text-emerald-700">{state.message}</span>}
      {state && !state.ok && <span className="text-sm text-rose-600">{state.error}</span>}
    </form>
  );
}
