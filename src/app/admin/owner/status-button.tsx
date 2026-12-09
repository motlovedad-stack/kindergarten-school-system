"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { setSchoolStatusAction } from "@/app/actions/owner";
import { Button } from "@/components/ui";

export function SchoolStatusButton({ schoolId, status }: { schoolId: string; status: "active" | "paused" }) {
  const t = useT();
  const next = status === "active" ? "paused" : "active";
  const [state, action, pending] = useActionState(setSchoolStatusAction.bind(null, schoolId, next), null);
  return (
    <form action={action} className="inline-flex flex-col items-end gap-1">
      <Button variant="secondary" disabled={pending} className="px-3 py-1.5 text-xs">
        {next === "paused" ? t("Tạm dừng trường") : t("Mở lại")}
      </Button>
      {state && !state.ok && <span className="max-w-48 text-xs text-rose-600">{state.error}</span>}
    </form>
  );
}
