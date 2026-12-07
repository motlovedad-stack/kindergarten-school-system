"use client";

import { useT } from "@/components/i18n";
import { useActionState, useRef, useState } from "react";
import { saveSettingsAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { SchoolSettings } from "@/lib/domain/types";

// Common Vietnamese banks and their NAPAS BIN (used by VietQR).
const BANKS: [string, string][] = [
  ["970436", "Vietcombank"],
  ["970415", "VietinBank"],
  ["970418", "BIDV"],
  ["970405", "Agribank"],
  ["970407", "Techcombank"],
  ["970422", "MB Bank"],
  ["970416", "ACB"],
  ["970432", "VPBank"],
  ["970403", "Sacombank"],
  ["970423", "TPBank"],
  ["970441", "VIB"],
  ["970437", "HDBank"],
  ["970443", "SHB"],
];

export function SettingsForm({ s }: { s: SchoolSettings }) {
  const t = useT();
  const [state, action, pending] = useActionState(saveSettingsAction, null);
  const lat = useRef<HTMLInputElement>(null);
  const lng = useRef<HTMLInputElement>(null);
  const [locMsg, setLocMsg] = useState("");
  const f = state && !state.ok ? state.fields : undefined;
  const [bin, setBin] = useState(s.bank_bin);
  const [acc, setAcc] = useState(s.bank_account_no);
  const [accName, setAccName] = useState(s.bank_account_name);
  const bankName = BANKS.find(([b]) => b === bin)?.[1];

  function useMyLocation() {
    if (!navigator.geolocation) return setLocMsg(t("Trình duyệt không hỗ trợ định vị."));
    setLocMsg(t("Đang lấy vị trí… hãy đứng trong trường để chính xác nhất."));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (lat.current) lat.current.value = p.coords.latitude.toFixed(6);
        if (lng.current) lng.current.value = p.coords.longitude.toFixed(6);
        setLocMsg(t("Đã điền (sai số ±{n} m). Nhớ bấm Lưu.", { n: Math.round(p.coords.accuracy) }));
      },
      () => setLocMsg(t("Không lấy được vị trí. Bạn có thể chép tọa độ từ Google Maps (nhấp chuột phải vào trường → dãy số ở trên cùng).")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  return (
    <form action={action} className="max-w-3xl space-y-6">
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("Thông tin trường")}</h2>
        <Field label={t("Tên trường")} name="school_name" error={f?.school_name}><input id="school_name" name="school_name" defaultValue={s.school_name} className="field" required maxLength={120} /></Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Vĩ độ trường")} name="school_latitude" error={f?.school_latitude}><input ref={lat} id="school_latitude" name="school_latitude" defaultValue={s.school_latitude ?? ""} className="field" inputMode="decimal" placeholder="10.776900" /></Field>
          <Field label={t("Kinh độ trường")} name="school_longitude" error={f?.school_longitude}><input ref={lng} id="school_longitude" name="school_longitude" defaultValue={s.school_longitude ?? ""} className="field" inputMode="decimal" placeholder="106.700900" /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={useMyLocation}>{t("📍 Dùng vị trí hiện tại")}</Button>
          {locMsg && <span className="text-sm text-slate-600">{locMsg}</span>}
        </div>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("Học phí & chuyển khoản (VietQR)")}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Mã BIN ngân hàng (6 số)")} name="bank_bin" error={f?.bank_bin} hint={t("Chọn trong danh sách hoặc nhập mã BIN của ngân hàng.")}>
            <input id="bank_bin" name="bank_bin" list="bank-bins" value={bin} onChange={(e) => setBin(e.target.value.replace(/\D/g, "").slice(0, 6))} className="field tabular-nums" inputMode="numeric" placeholder="970436" />
            <datalist id="bank-bins">{BANKS.map(([b, n]) => <option key={b} value={b}>{n}</option>)}</datalist>
          </Field>
          <Field label={t("Số tài khoản")} name="bank_account_no" error={f?.bank_account_no}>
            <input id="bank_account_no" name="bank_account_no" value={acc} onChange={(e) => setAcc(e.target.value.trim())} className="field tabular-nums" inputMode="numeric" maxLength={25} />
          </Field>
          <Field label={t("Tên chủ tài khoản")} name="bank_account_name" error={f?.bank_account_name} hint={t("Viết hoa không dấu, đúng như trên ngân hàng.")}>
            <input id="bank_account_name" name="bank_account_name" value={accName} onChange={(e) => setAccName(e.target.value.toUpperCase())} className="field" maxLength={60} placeholder="TRUONG MAM NON ..." />
          </Field>
          <Field label={t("Số ngày ăn chuẩn/tháng")} name="default_meal_days_per_month" error={f?.default_meal_days_per_month} hint={t("Dùng để tính tiền ăn khi tạo bảng thu phí.")}>
            <input id="default_meal_days_per_month" type="number" name="default_meal_days_per_month" defaultValue={s.default_meal_days_per_month} className="field" min={1} max={31} required />
          </Field>
        </div>
        {bankName && <p className="text-sm text-slate-600">{t("Ngân hàng:")} <b>{bankName}</b></p>}
        {/^\d{6}$/.test(bin) && acc.length >= 4 && (
          <div className="flex flex-wrap items-start gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://img.vietqr.io/image/${bin}-${encodeURIComponent(acc)}-compact2.png?amount=10000&addInfo=${encodeURIComponent("KIEM TRA")}&accountName=${encodeURIComponent(accName)}`} alt={t("Mã QR kiểm tra")} width={160} height={190} className="rounded-lg bg-white" />
            <p className="max-w-xs text-sm text-slate-600">{t("Mã QR thử 10.000 đ. Hãy quét bằng app ngân hàng để kiểm tra đúng tên tài khoản trước khi gửi báo phí cho phụ huynh (không cần chuyển tiền).")}</p>
          </div>
        )}
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("Chấm công nhân sự (GPS)")}</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label={t("Bán kính cho phép (m)")} name="attendance_radius_m" error={f?.attendance_radius_m} hint="VD: 200"><input id="attendance_radius_m" type="number" name="attendance_radius_m" defaultValue={s.attendance_radius_m} className="field" min={20} max={5000} required /></Field>
          <Field label={t("Sai số GPS tối đa (m)")} name="gps_accuracy_threshold_m" error={f?.gps_accuracy_threshold_m} hint={t("Kém chính xác hơn sẽ bị gắn cờ.")}><input id="gps_accuracy_threshold_m" type="number" name="gps_accuracy_threshold_m" defaultValue={s.gps_accuracy_threshold_m} className="field" min={5} max={5000} required /></Field>
          <Field label={t("Tuổi vị trí tối đa (giây)")} name="max_position_age_s" error={f?.max_position_age_s} hint={t("Vị trí cũ hơn sẽ bị gắn cờ.")}><input id="max_position_age_s" type="number" name="max_position_age_s" defaultValue={s.max_position_age_s} className="field" min={10} max={3600} required /></Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="auto_approve_verified" defaultChecked={s.auto_approve_verified} className="mt-1 h-4 w-4" />
          <span>{t("Tự động duyệt ca có cả giờ vào và giờ ra đều xác minh GPS. Các ca khác chờ duyệt.")}</span>
        </label>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("Giờ làm việc")}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("Giờ bắt đầu làm")} name="work_start_time" hint={t("Để trống để tắt theo dõi đi muộn.")}><input id="work_start_time" type="time" name="work_start_time" defaultValue={s.work_start_time} className="field" /></Field>
          <Field label={t("Cho phép trễ (phút)")} name="late_grace_minutes" error={f?.late_grace_minutes}><input id="late_grace_minutes" type="number" name="late_grace_minutes" defaultValue={s.late_grace_minutes} className="field" min={0} max={120} required /></Field>
        </div>
      </Card>
      <Card className="space-y-3 p-5">
        <Field label={t("Lý do thay đổi (không bắt buộc, lưu vào nhật ký)")} name="reason"><input id="reason" name="reason" className="field" maxLength={500} /></Field>
        <Button disabled={pending}>{pending ? t("Đang lưu…") : t("Lưu cài đặt")}</Button>
      </Card>
    </form>
  );
}
