"use client";

import { useT } from "@/components/i18n";
import { useActionState } from "react";
import Link from "next/link";
import { saveStudentAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { SchoolClass, Student } from "@/lib/domain/types";
import { amountForInput, currencyLabel } from "@/lib/domain/locale";

export function StudentForm({ student, classes, currency }: { student?: Student; classes: SchoolClass[]; currency: string }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveStudentAction.bind(null, student?.student_id ?? null), null);
  const f = state && !state.ok ? state.fields : undefined;
  if (state?.ok && !student)
    return (
      <Card className="max-w-2xl space-y-3 p-5">
        <Alert tone="green">{state.message}</Alert>
        <div className="flex gap-4"><Link className="font-medium text-brand-700" href={`/admin/students/${state.data}`}>{t("Mở hồ sơ")}</Link><button type="button" className="font-medium text-brand-700" onClick={() => window.location.reload()}>{t("Thêm bé khác")}</button></div>
      </Card>
    );
  const s = student;
  return (
    <Card className="max-w-3xl p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Họ tên")} name="full_name" error={f?.full_name}><input id="full_name" name="full_name" defaultValue={s?.full_name} className="field" required maxLength={120} /></Field>
          <Field label={t("Ngày sinh")} name="date_of_birth" error={f?.date_of_birth}><input id="date_of_birth" type="date" name="date_of_birth" defaultValue={s?.date_of_birth} className="field" /></Field>
          <Field label={t("Giới tính")} name="gender">
            <select id="gender" name="gender" defaultValue={s?.gender ?? ""} className="field"><option value="">—</option><option value="female">{t("Nữ")}</option><option value="male">{t("Nam")}</option><option value="other">{t("Khác")}</option></select>
          </Field>
          <Field label={t("Lớp")} name="class_id" error={f?.class_id}>
            <select id="class_id" name="class_id" defaultValue={s?.class_id ?? ""} className="field"><option value="">{t("Chưa xếp lớp")}</option>{classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}</select>
          </Field>
          <Field label={t("Ngày nhập học")} name="enrollment_date" error={f?.enrollment_date}><input id="enrollment_date" type="date" name="enrollment_date" defaultValue={s?.enrollment_date} className="field" /></Field>
          <Field label={t("Trạng thái")} name="status">
            <select id="status" name="status" defaultValue={s?.status ?? "active"} className="field"><option value="active">{t("Đang học")}</option><option value="paused">{t("Tạm nghỉ")}</option><option value="inactive">{t("Đã nghỉ")}</option></select>
          </Field>
          <Field label={t("Học phí riêng ({c}/tháng)", { c: currencyLabel(currency) })} name="custom_tuition_fee" error={f?.custom_tuition_fee} hint={t("Để trống để dùng học phí của lớp.")}>
            <input id="custom_tuition_fee" name="custom_tuition_fee" inputMode="numeric" defaultValue={s?.custom_tuition_fee != null ? amountForInput(s.custom_tuition_fee, currency) || "0" : ""} className="field tabular-nums" placeholder={t("Theo lớp")} />
          </Field>
        </div>
        <h3 className="border-t border-slate-100 pt-4 font-semibold">{t("Phụ huynh")}</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label={t("Họ tên")} name="parent_name" error={f?.parent_name}><input id="parent_name" name="parent_name" defaultValue={s?.parent_name} className="field" maxLength={120} /></Field>
          <Field label={t("Số điện thoại (Zalo)")} name="parent_phone" error={f?.parent_phone}><input id="parent_phone" type="tel" name="parent_phone" defaultValue={s?.parent_phone} className="field" maxLength={20} /></Field>
          <Field label="E-mail" name="parent_email" error={f?.parent_email}><input id="parent_email" type="email" name="parent_email" defaultValue={s?.parent_email} className="field" maxLength={200} /></Field>
        </div>
        <h3 className="border-t border-slate-100 pt-4 font-semibold">{t("Liên hệ khẩn cấp")}</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Họ tên")} name="emergency_contact_name"><input id="emergency_contact_name" name="emergency_contact_name" defaultValue={s?.emergency_contact_name} className="field" maxLength={120} /></Field>
          <Field label={t("Số điện thoại")} name="emergency_contact_phone" error={f?.emergency_contact_phone}><input id="emergency_contact_phone" type="tel" name="emergency_contact_phone" defaultValue={s?.emergency_contact_phone} className="field" maxLength={20} /></Field>
        </div>
        <Button disabled={pending}>{pending ? t("Đang lưu…") : student ? t("Lưu thay đổi") : t("Thêm học sinh")}</Button>
      </form>
    </Card>
  );
}
