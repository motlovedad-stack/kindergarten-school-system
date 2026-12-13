"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import Link from "next/link";
import { createStaffAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import { StaffFields } from "../staff-fields";

export function NewStaffForm({ canPrincipal, multiSchool, courses = false }: { canPrincipal: boolean; multiSchool: boolean; courses?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState(createStaffAction, null);
  if (state?.ok)
    return (
      <Card className="max-w-2xl space-y-3 p-5">
        <Alert tone="green">{state.message}</Alert>
        <div className="flex gap-3">
          <Link className="font-medium text-brand-700" href={`/admin/staff/${state.data}`}>{t("Mở hồ sơ")}</Link>
          <button type="button" className="font-medium text-brand-700" onClick={() => window.location.reload()}>{t("Thêm người khác")}</button>
        </div>
      </Card>
    );
  const fields = state && !state.ok ? state.fields : undefined;
  return (
    <Card className="max-w-3xl p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <StaffFields fields={fields} canPrincipal={canPrincipal} courses={courses} />
        <div className="border-t border-slate-100 pt-4">
          <Field label={t("Mật khẩu tạm")} name="initial_password" error={fields?.initial_password} hint={<>{t("Ít nhất 8 ký tự gồm chữ và số. Nhân sự phải đổi khi đăng nhập lần đầu.")}{multiSchool && <> {t("Nếu e-mail này đã có tài khoản ở trường khác, người đó dùng luôn mật khẩu hiện tại và có thể để trống ô này.")}</>}</>}>
            <input id="initial_password" name="initial_password" type="text" autoComplete="off" className="field max-w-sm" required={!multiSchool} minLength={8} maxLength={128} />
          </Field>
        </div>
        <Button disabled={pending}>{pending ? t("Đang tạo…") : t("Tạo nhân sự")}</Button>
      </form>
    </Card>
  );
}
