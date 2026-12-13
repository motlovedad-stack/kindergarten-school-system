"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { adminResetPasswordAction, setStaffActiveAction, updateStaffAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import { StaffFields } from "../staff-fields";
import type { Staff } from "@/lib/domain/types";

export function EditStaffForm({ id, staff, canPrincipal, courses = false }: { id: string; staff: Staff; canPrincipal: boolean; courses?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(updateStaffAction.bind(null, id), null);
  return (
    <Card className="p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <StaffFields s={staff} fields={state && !state.ok ? state.fields : undefined} canPrincipal={canPrincipal} courses={courses} />
        <Field label={t("Lý do thay đổi (không bắt buộc, lưu vào nhật ký)")} name="reason"><input id="reason" name="reason" className="field" maxLength={500} /></Field>
        <Button disabled={pending}>{pending ? t("Đang lưu…") : t("Lưu thay đổi")}</Button>
      </form>
    </Card>
  );
}

export function StatusForm({ id, active }: { id: string; active: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(setStaffActiveAction.bind(null, id, !active), null);
  return (
    <Card className="p-5">
      <h2 className="mb-2 font-semibold">{active ? t("Cho nghỉ việc") : t("Kích hoạt lại")}</h2>
      <p className="mb-3 text-sm text-slate-500">{active ? t("Chặn đăng nhập và ẩn khỏi danh sách. Lịch sử chấm công và lương vẫn được giữ.") : t("Cho phép đăng nhập lại bằng mật khẩu cũ.")}</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <input name="reason" className="field" placeholder={active ? t("Lý do (bắt buộc)") : t("Lý do (không bắt buộc)")} required={active} maxLength={500} />
        <Button variant={active ? "danger" : "primary"} disabled={pending} className="w-full">{active ? t("Cho nghỉ việc") : t("Kích hoạt lại")}</Button>
      </form>
    </Card>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(adminResetPasswordAction.bind(null, id), null);
  return (
    <Card className="p-5">
      <h2 className="mb-2 font-semibold">{t("Đặt mật khẩu tạm")}</h2>
      <p className="mb-3 text-sm text-slate-500">{t("Dành cho nhân sự quên mật khẩu hoặc không có e-mail. Họ phải đổi khi đăng nhập lần sau.")}</p>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <input name="password" type="text" autoComplete="off" className="field" placeholder={t("Mật khẩu tạm mới")} required minLength={8} maxLength={128} />
        <Button variant="secondary" disabled={pending} className="w-full">{t("Đặt mật khẩu")}</Button>
      </form>
    </Card>
  );
}
