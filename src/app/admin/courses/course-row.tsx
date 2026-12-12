"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { saveCourseAction } from "@/app/actions/courses";
import { Button } from "@/components/ui";
import type { Course } from "@/lib/domain/courses";
import { FEE_PLANS } from "@/lib/domain/courses";
import { amountForInput, currencyLabel } from "@/lib/domain/locale";
import { FEE_PLAN_LABEL } from "./labels";

export function CourseRow({ c, currency }: { c?: Course; currency: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveCourseAction.bind(null, c?.course_id ?? null), null);
  const f = state && !state.ok ? state.fields : undefined;
  return (
    <form action={action} className="grid items-end gap-2 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_1fr_1.2fr_1.2fr_0.9fr_0.9fr_1fr_auto]">
      <label className="text-xs font-medium text-slate-600">{t("Tên khóa học")}<input name="name" defaultValue={c?.name} className="field mt-1" required maxLength={120} placeholder={t("VD: Tiếng Anh giao tiếp A1")} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Môn")}<input name="subject" defaultValue={c?.subject} className="field mt-1" maxLength={80} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Trình độ")}<input name="level" defaultValue={c?.level} className="field mt-1" maxLength={80} /></label>
      <label className="text-xs font-medium text-slate-600">{t("Cách thu phí")}
        <select name="fee_plan" defaultValue={c?.fee_plan ?? "monthly"} className="field mt-1">
          {FEE_PLANS.map((p) => <option key={p} value={p}>{t(FEE_PLAN_LABEL[p])}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">{t("Học phí ({c})", { c: currencyLabel(currency) })}<input name="price" inputMode="numeric" defaultValue={amountForInput(c?.price, currency)} className="field mt-1 tabular-nums" /></label>
      <label className="text-xs font-medium text-slate-600">{t("Buổi/gói")}<input name="package_sessions" inputMode="numeric" defaultValue={c?.package_sessions || ""} className="field mt-1 tabular-nums" />{f?.package_sessions && <span className="text-rose-600">{f.package_sessions}</span>}</label>
      <label className="text-xs font-medium text-slate-600">{t("Tổng số buổi")}<input name="total_sessions" inputMode="numeric" defaultValue={c?.total_sessions || ""} className="field mt-1 tabular-nums" placeholder="0" /></label>
      <label className="text-xs font-medium text-slate-600">{t("Trạng thái")}
        <select name="status" defaultValue={c?.status ?? "active"} className="field mt-1"><option value="active">{t("Đang mở")}</option><option value="archived">{t("Lưu trữ")}</option></select>
      </label>
      <input type="hidden" name="session_minutes" value={c?.session_minutes ?? 0} />
      <Button disabled={pending} variant={c ? "secondary" : "primary"}>{c ? t("Lưu") : t("Thêm")}</Button>
      {state && !state.ok && <p className="text-sm text-rose-600 lg:col-span-9">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700 lg:col-span-9">{state.message}</p>}
    </form>
  );
}
