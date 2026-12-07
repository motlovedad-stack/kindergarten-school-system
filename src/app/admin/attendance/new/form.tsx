"use client";

import { useActionState } from "react";
import Link from "next/link";
import { createManualAttendanceAction } from "@/app/actions/attendance";
import { Alert, Button, Card, Field } from "@/components/ui";

export function ManualForm({ staff, today }: { staff: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState(createManualAttendanceAction, null);
  return (
    <Card className="max-w-lg p-5">
      <form action={action} className="space-y-4">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && (
          <Alert tone="green">
            {state.message} <Link className="font-semibold underline" href={`/admin/attendance/${state.data}`}>Mở bản ghi</Link>
          </Alert>
        )}
        <Field label="Nhân sự" name="staff_id">
          <select id="staff_id" name="staff_id" className="field" required defaultValue="">
            <option value="" disabled>Chọn…</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Ngày" name="date"><input type="date" id="date" name="date" max={today} defaultValue={today} className="field" required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Giờ vào" name="clock_in"><input type="time" id="clock_in" name="clock_in" className="field" required /></Field>
          <Field label="Giờ ra" name="clock_out"><input type="time" id="clock_out" name="clock_out" className="field" required /></Field>
        </div>
        <Field label="Ghi chú" name="notes"><textarea id="notes" name="notes" className="field" rows={2} maxLength={500} /></Field>
        <Field label="Lý do (bắt buộc)" name="reason"><input id="reason" name="reason" className="field" required maxLength={500} placeholder="VD: Điện thoại hết pin, hiệu trưởng xác nhận" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="approve" defaultChecked className="h-4 w-4" /> Duyệt luôn</label>
        <Button disabled={pending} className="w-full">{pending ? "Đang lưu…" : "Thêm chấm công"}</Button>
      </form>
    </Card>
  );
}
