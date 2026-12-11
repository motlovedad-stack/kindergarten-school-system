"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { correctAttendanceAction, reviewAttendanceAction } from "@/app/actions/attendance";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { ApprovalStatus } from "@/lib/domain/types";

export function ReviewForms({ id, status, hasClockOut }: { id: string; status: ApprovalStatus; hasClockOut: boolean }) {
  const t = useT();
  const [aState, approve, aPending] = useActionState(reviewAttendanceAction.bind(null, id, "approve"), null);
  const [rState, reject, rPending] = useActionState(reviewAttendanceAction.bind(null, id, "reject"), null);
  const state = aState ?? rState;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">{t("Duyệt")}</h2>
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      {!hasClockOut && <Alert tone="amber">{t("Chưa chấm công ra. Dùng biểu mẫu chỉnh sửa bên dưới để thêm giờ về.")}</Alert>}
      <form action={approve} className="space-y-2">
        <input name="reason" placeholder={t("Ghi chú (không bắt buộc)")} className="field" maxLength={500} />
        <Button disabled={aPending || !hasClockOut || status === "approved"} className="w-full">{status === "approved" ? t("Đã duyệt") : t("Duyệt")}</Button>
      </form>
      <form action={reject} className="space-y-2 border-t border-slate-100 pt-3">
        <input name="reason" placeholder={t("Lý do từ chối (bắt buộc)")} className="field" required maxLength={500} />
        <Button variant="danger" disabled={rPending || status === "rejected"} className="w-full">{status === "rejected" ? t("Đã từ chối") : t("Từ chối")}</Button>
      </form>
    </Card>
  );
}

export function CorrectionForm({ id, defaults }: { id: string; defaults: { date: string; clockIn: string; clockOut: string; approval: ApprovalStatus; notes: string } }) {
  const t = useT();
  const [state, action, pending] = useActionState(correctAttendanceAction.bind(null, id), null);
  const fe = state && !state.ok ? state.fields : undefined;
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">{t("Chỉnh sửa bản ghi")}</h2>
      <p className="mb-3 text-xs text-slate-500">{t("Giờ của trường. Giá trị gốc được lưu trong nhật ký.")}</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <Field label={t("Ngày")} name="date"><input type="date" id="date" name="date" defaultValue={defaults.date} className="field" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Giờ vào")} name="clock_in"><input type="time" id="clock_in" name="clock_in" defaultValue={defaults.clockIn} className="field" required /></Field>
          <Field label={t("Giờ ra")} name="clock_out"><input type="time" id="clock_out" name="clock_out" defaultValue={defaults.clockOut} className="field" /></Field>
        </div>
        <Field label={t("Trạng thái duyệt sau khi sửa")} name="approval">
          <select id="approval" name="approval" defaultValue={defaults.approval === "rejected" ? "rejected" : "approved"} className="field">
            <option value="approved">{t("Đã duyệt")}</option>
            <option value="pending">{t("Chờ duyệt")}</option>
            <option value="rejected">{t("Từ chối")}</option>
          </select>
        </Field>
        <Field label={t("Ghi chú")} name="notes"><textarea id="notes" name="notes" defaultValue={defaults.notes} className="field" rows={2} maxLength={500} /></Field>
        <Field label={t("Lý do thay đổi (bắt buộc)")} name="reason" error={fe?._}>
          <input id="reason" name="reason" className="field" required maxLength={500} placeholder={t("VD: Quên chấm ra, xác nhận về lúc 16:00")} />
        </Field>
        <Button disabled={pending} className="w-full">{pending ? t("Đang lưu…") : t("Lưu chỉnh sửa")}</Button>
      </form>
    </Card>
  );
}
