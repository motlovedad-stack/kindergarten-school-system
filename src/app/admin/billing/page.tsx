import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, buttonClass, Alert } from "@/components/ui";
import { vnDate } from "@/lib/domain/time";
import { formatVnd } from "@/lib/domain/payroll";
import { isMonth } from "@/lib/domain/billing";
import { BillingTable, GenerateButton } from "./client";

export const metadata = { title: "Học phí & Công nợ" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor("billing:manage");
  const sp = await searchParams;
  const month = sp.month && isMonth(sp.month) ? sp.month : vnDate().slice(0, 7);
  const status = sp.status === "paid" || sp.status === "unpaid" ? sp.status : "";
  const data = await services().billing.list(actor, { month, classId: sp.class || undefined, status });
  const mm = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  return (
    <>
      <PageHeader title="Học phí & Công nợ" subtitle={`Tháng ${mm}`} actions={<GenerateButton month={month} label={`Tạo bảng thu phí tháng ${mm}`} missing={data.missing} />} />
      {!data.bankConfigured && (
        <div className="mb-4"><Alert tone="amber">Chưa cấu hình tài khoản ngân hàng nên chưa tạo được mã VietQR. <Link className="font-semibold underline" href="/admin/settings">Vào Cài đặt</Link>.</Alert></div>
      )}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Tổng phải thu</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatVnd(data.totals.due)}</p><p className="text-xs text-slate-500">{data.totals.count} hóa đơn</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Đã thu</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{formatVnd(data.totals.paid)}</p><p className="text-xs text-slate-500">{data.totals.paidCount} bé đã đóng</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">Còn nợ</p><p className="mt-1 text-2xl font-bold tabular-nums text-rose-700">{formatVnd(data.totals.outstanding)}</p><p className="text-xs text-slate-500">{data.totals.unpaidCount} bé chưa đóng</p></Card>
      </div>
      <Card className="mb-4 p-4">
        <form method="get" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="text-xs font-medium text-slate-600">Tháng<input type="month" name="month" defaultValue={month} className="field mt-1" /></label>
          <label className="text-xs font-medium text-slate-600">Lớp
            <select name="class" defaultValue={sp.class ?? ""} className="field mt-1">
              <option value="">Tất cả lớp</option>
              {data.classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">Trạng thái
            <select name="status" defaultValue={status} className="field mt-1">
              <option value="">Tất cả</option>
              <option value="unpaid">Chưa đóng</option>
              <option value="paid">Đã đóng</option>
            </select>
          </label>
          <div className="flex items-end"><button className={buttonClass("secondary", "w-full")}>Lọc</button></div>
        </form>
      </Card>
      <BillingTable
        items={data.items.map((i) => ({ ...i.invoice, studentName: i.studentName, className: i.className, parentPhone: i.parentPhone, memo: i.memo, qrUrl: i.qrUrl, message: i.message }))}
        emptyText={data.totals.count === 0 ? `Chưa có hóa đơn tháng ${mm}. Bấm "Tạo bảng thu phí" để tạo cho tất cả học sinh đang học.` : "Không có hóa đơn phù hợp bộ lọc."}
      />
    </>
  );
}
