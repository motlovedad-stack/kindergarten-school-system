"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { generatePayrollAction } from "@/app/actions/admin";
import { Button } from "@/components/ui";

export function GenerateButton({ from, to, pending }: { from: string; to: string; pending: number }) {
  const t = useT();
  const [state, action, busy] = useActionState(generatePayrollAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <Button disabled={busy}>{busy ? t("Đang lưu…") : t("Lưu bảng lương")}</Button>
      {pending > 0 && <span className="text-sm text-amber-700">{t("Còn {n} bản ghi chờ duyệt. Hãy duyệt trước để tính lương chính xác.", { n: pending })}</span>}
      {state?.ok && <span className="text-sm text-emerald-700">{state.message}</span>}
      {state && !state.ok && <span className="text-sm text-rose-600">{state.error}</span>}
    </form>
  );
}
