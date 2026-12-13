"use client";

import { useT } from "@/components/i18n";
import { Field } from "@/components/ui";
import type { Staff } from "@/lib/domain/types";

export function StaffFields({ s, fields, canPrincipal, courses = false }: { s?: Partial<Staff>; fields?: Record<string, string>; canPrincipal: boolean; courses?: boolean }) {
  const t = useT();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label={t("Họ tên")} name="full_name" error={fields?.full_name}><input id="full_name" name="full_name" defaultValue={s?.full_name} className="field" required maxLength={120} /></Field>
      <Field label={t("Tên đăng nhập")} name="username" error={fields?.username} hint={t("Dùng để đăng nhập. Chữ thường không dấu, số, dấu chấm, gạch ngang.")}><input id="username" name="username" defaultValue={s?.username} className="field" required autoCapitalize="none" pattern="[A-Za-z0-9._\-]{3,32}" maxLength={32} /></Field>
      <Field label={t("E-mail (không bắt buộc)")} name="email" error={fields?.email} hint={t("Cần để tự đặt lại mật khẩu.")}><input id="email" type="email" name="email" defaultValue={s?.email} className="field" maxLength={200} /></Field>
      <Field label={t("Số điện thoại")} name="phone" error={fields?.phone}><input id="phone" type="tel" name="phone" defaultValue={s?.phone} className="field" maxLength={20} /></Field>
      <Field label={t("Chức vụ")} name="job_title" error={fields?.job_title}><input id="job_title" name="job_title" defaultValue={s?.job_title} className="field" maxLength={80} /></Field>
      <Field label={t("Vai trò")} name="role" error={fields?.role}>
        <select id="role" name="role" defaultValue={s?.role ?? "teacher"} className="field">
          <option value="teacher">{t("Giáo viên")}</option>
          <option value="admin">{t("Quản trị viên")}</option>
          {(canPrincipal || s?.role === "principal") && <option value="principal">{t("Hiệu trưởng")}</option>}
        </select>
      </Field>
      <Field label={t("Lương theo giờ (đ)")} name="hourly_rate" error={fields?.hourly_rate}><input id="hourly_rate" type="number" inputMode="numeric" min={0} step={1000} name="hourly_rate" defaultValue={s?.hourly_rate ?? 0} className="field" required /></Field>
      {courses && (
        <>
          <Field label={t("Cách tính lương")} name="pay_type" error={fields?.pay_type}>
            <select id="pay_type" name="pay_type" defaultValue={s?.pay_type ?? "hourly"} className="field">
              <option value="hourly">{t("Theo giờ")}</option>
              <option value="per_session">{t("Theo buổi dạy")}</option>
              <option value="both">{t("Theo giờ và theo buổi dạy")}</option>
            </select>
          </Field>
          <Field label={t("Lương mỗi buổi dạy")} name="session_rate" error={fields?.session_rate} hint={t("Lớp có lương buổi riêng thì dùng lương của lớp.")}><input id="session_rate" type="number" inputMode="numeric" min={0} step={1000} name="session_rate" defaultValue={s?.session_rate ?? 0} className="field" /></Field>
        </>
      )}
      <Field label={t("Ngày bắt đầu làm")} name="start_date" error={fields?.start_date}><input id="start_date" type="date" name="start_date" defaultValue={s?.start_date} className="field" /></Field>
      <Field label={t("Link ảnh đại diện (không bắt buộc)")} name="profile_picture_url" error={fields?.profile_picture_url}><input id="profile_picture_url" type="url" name="profile_picture_url" defaultValue={s?.profile_picture_url} className="field" placeholder="https://…" /></Field>
    </div>
  );
}
