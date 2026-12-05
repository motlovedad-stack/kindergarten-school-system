"use client";

import { useActionState } from "react";
import { saveClassAction } from "@/app/actions/admin";
import { Button } from "@/components/ui";
import type { SchoolClass } from "@/lib/domain/types";

export function ClassRow({ c, teachers, count }: { c?: SchoolClass; teachers: { id: string; name: string }[]; count: number }) {
  const [state, action, pending] = useActionState(saveClassAction.bind(null, c?.class_id ?? null), null);
  return (
    <form action={action} className="grid items-end gap-2 p-4 md:grid-cols-[2fr_1fr_2fr_1fr_auto]">
      <label className="text-xs font-medium text-slate-600">Class name<input name="class_name" defaultValue={c?.class_name} className="field mt-1" required maxLength={60} /></label>
      <label className="text-xs font-medium text-slate-600">Age group<input name="age_group" defaultValue={c?.age_group} className="field mt-1" placeholder="e.g. 3-4" maxLength={40} /></label>
      <label className="text-xs font-medium text-slate-600">Main teacher
        <select name="assigned_teacher" defaultValue={c?.assigned_teacher ?? ""} className="field mt-1">
          <option value="">—</option>
          {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">Status
        <select name="status" defaultValue={c?.status ?? "active"} className="field mt-1"><option value="active">Active</option><option value="inactive">Inactive</option></select>
      </label>
      <div className="flex items-center gap-2">
        <Button disabled={pending} variant={c ? "secondary" : "primary"}>{c ? "Save" : "Add"}</Button>
        {c && <span className="whitespace-nowrap text-xs text-slate-500">{count} students</span>}
      </div>
      {state && !state.ok && <p className="text-sm text-rose-600 md:col-span-5">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700 md:col-span-5">{state.message}</p>}
    </form>
  );
}
