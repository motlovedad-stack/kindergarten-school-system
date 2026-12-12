"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { markHeldAction } from "@/app/actions/courses";
import { Alert, Button } from "@/components/ui";

/** The lesson's teacher (or an admin) confirms the lesson took place. */
export function MarkHeld({ id }: { id: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(markHeldAction.bind(null, id), null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="min-w-56 flex-1 text-xs font-medium text-slate-600">{t("Ghi chú buổi học (không bắt buộc)")}<input name="note" className="field mt-1" maxLength={200} placeholder={t("VD: học xong bài 3")} /></label>
      <Button disabled={pending}>{t("Xác nhận đã dạy")}</Button>
      {state && <div className="w-full"><Alert tone={state.ok ? "green" : "red"}>{state.ok ? state.message : state.error}</Alert></div>}
    </form>
  );
}
