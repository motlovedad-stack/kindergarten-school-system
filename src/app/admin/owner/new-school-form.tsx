"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import { createSchoolAction } from "@/app/actions/owner";
import { Alert, Button, Card, Field } from "@/components/ui";

export function NewSchoolForm() {
  const t = useT();
  const [state, action, pending] = useActionState(createSchoolAction, null);
  const fields = state && !state.ok ? state.fields : undefined;
  const done = state?.ok ? (state.data as { name: string; linked: boolean }) : null;
  return (
    <Card className="max-w-3xl p-5">
      <h2 className="mb-1 font-semibold">{t("Thêm trường mới")}</h2>
      <p className="mb-4 text-sm text-slate-500">
        {t("Tạo trường cùng tài khoản hiệu trưởng đầu tiên. Hiệu trưởng đăng nhập, điền cài đặt của trường, rồi thêm lớp, nhân sự và học sinh như bình thường.")}
      </p>
      {done && (
        <Alert tone="green">
          {t("Đã tạo trường {name}.", { name: done.name })}{" "}
          {done.linked
            ? t("E-mail của hiệu trưởng đã có tài khoản nên họ đăng nhập bằng mật khẩu hiện tại và chọn trường mới.")
            : t("Hãy gửi cho hiệu trưởng địa chỉ trang web, e-mail và mật khẩu tạm. Họ phải đổi mật khẩu khi đăng nhập lần đầu.")}
        </Alert>
      )}
      <form action={action} className="mt-4 space-y-4" key={done ? done.name : "form"}>
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Tên trường")} name="name" error={fields?.name}>
            <input id="name" name="name" className="field" required maxLength={100} />
          </Field>
          <Field label={t("Mã trường")} name="code" error={fields?.code} hint={t("Chữ không dấu, số, gạch ngang. VD: hoa-sen")}>
            <input id="code" name="code" className="field" required pattern="[a-zA-Z0-9][a-zA-Z0-9-]{1,39}" maxLength={40} autoCapitalize="none" />
          </Field>
          <Field label={t("Họ tên hiệu trưởng")} name="principal_name" error={fields?.principal_name}>
            <input id="principal_name" name="principal_name" className="field" required maxLength={120} />
          </Field>
          <Field label={t("E-mail hiệu trưởng")} name="principal_email" error={fields?.principal_email}>
            <input id="principal_email" name="principal_email" type="email" className="field" required maxLength={200} autoCapitalize="none" />
          </Field>
          <Field label={t("Tên đăng nhập của hiệu trưởng")} name="principal_username" error={fields?.principal_username}>
            <input id="principal_username" name="principal_username" className="field" required minLength={3} maxLength={32} autoCapitalize="none" />
          </Field>
          <Field label={t("Mật khẩu tạm")} name="initial_password" error={fields?.initial_password} hint={t("Bỏ trống nếu e-mail này đã có tài khoản ở trường khác.")}>
            <input id="initial_password" name="initial_password" type="text" autoComplete="off" className="field" minLength={8} maxLength={128} />
          </Field>
        </div>
        <Button disabled={pending}>{pending ? t("Đang tạo…") : t("Tạo trường")}</Button>
      </form>
    </Card>
  );
}
