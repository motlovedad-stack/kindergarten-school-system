"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { saveClassAction } from "@/app/actions/admin";
import { Button } from "@/components/ui";
import type { SchoolClass } from "@/lib/domain/types";
import { amountForInput, currencyLabel } from "@/lib/domain/locale";

export function ClassRow({ c, teachers, count, currency }: { c?: SchoolClass; teachers: { id: string; name: string }[]; count: number; currency: string }) {
  const t = useT();
  const unit = currencyLabel(currency);
  const vnd = currency === "VND";
  const [state, action, pending] = useActionState(saveClassAction.bind(null, c?.class_id ?? null), null);
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_2fr_1.3fr_1.1fr_1fr_auto]">
      <label className="text-xs font-medium text-slate-600">{t("Tên lớp")}<input name="class_name" defaultValue={c?.class_name} className="field mt-1" required maxLength={60} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Độ tuổi")}<input name="age_group" defaultValue={c?.age_group} className="field mt-1" placeholder="VD: 3-4" maxLength={40} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Giáo viên chủ nhiệm")}
        <select name="assigned_teacher" defaultValue={c?.assigned_teacher ?? ""} className="field mt-1">
          <option value="">—</option>
          {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Học phí/tháng ({c})", { c: unit })}<input name="default_tuition_fee" inputMode="numeric" defaultValue={amountForInput(c?.default_tuition_fee, currency)} className="field mt-1 tabular-nums" placeholder={vnd ? "3.500.000" : "3,500"} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Tiền ăn/ngày ({c})", { c: unit })}<input name="default_meal_fee_per_day" inputMode="numeric" defaultValue={amountForInput(c?.default_meal_fee_per_day, currency)} className="field mt-1 tabular-nums" placeholder={vnd ? "35.000" : "50"} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Trạng thái")}
        <select name="status" defaultValue={c?.status ?? "active"} className="field mt-1"><option value="active">{t("Hoạt động")}</option><option value="inactive">{t("Ngừng")}</option></select>
      </label>
      <div className="flex items-center gap-2">
        <Button disabled={pending} variant={c ? "secondary" : "primary"}>{c ? t("Lưu") : t("Thêm")}</Button>
        {c && <span className="whitespace-nowrap text-xs text-slate-500">{t("{n} bé", { n: count })}</span>}
      </div>
      {state && !state.ok && <p className="text-sm text-rose-600 lg:col-span-7">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700 lg:col-span-7">{state.message}</p>}
    </form>
  );
}
