import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card, PageHeader, buttonClass, Alert } from "@/components/ui";
import { schoolDate } from "@/lib/domain/time";
import { formatMoney } from "@/lib/domain/locale";
import { isMonth } from "@/lib/domain/billing";
import { LOW_PACKAGE_LESSONS } from "@/lib/domain/course-fees";
import { BillingTable, GenerateButton } from "./client";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Học phí & Công nợ") };
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("billing:manage");
  const { timeZone: tz, currency, country } = await schoolLocale(actor.school_id);
  const sp = await searchParams;
  const month = sp.month && isMonth(sp.month) ? sp.month : schoolDate(new Date(), tz).slice(0, 7);
  const status = sp.status === "paid" || sp.status === "unpaid" ? sp.status : "";
  const [data, low] = await Promise.all([
    services(actor).billing.list(actor, { month, classId: sp.class || undefined, status }),
    services(actor).billing.lowPackages(actor),
  ]);
  const mm = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  return (
    <>
      <PageHeader title={t("Học phí & Công nợ")} subtitle={t("Tháng {m}", { m: mm })} actions={<GenerateButton month={month} label={t("Tạo bảng thu phí tháng {m}", { m: mm })} missing={data.missing} />} />
      {!data.bankConfigured && (
        <div className="mb-4"><Alert tone="amber">{data.paymentMethod === "own_qr" ? t("Chưa có ảnh mã QR hoặc hướng dẫn thanh toán của trường.") : t("Chưa cấu hình tài khoản ngân hàng nên chưa tạo được mã VietQR.")} <Link className="font-semibold underline" href="/admin/settings">{t("Vào Cài đặt")}</Link>.</Alert></div>
      )}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("Tổng phải thu")}</p><p className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(data.totals.due, currency)}</p><p className="text-xs text-slate-500">{t("{n} hóa đơn", { n: data.totals.count })}</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("Đã thu")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{formatMoney(data.totals.paid, currency)}</p><p className="text-xs text-slate-500">{t("{n} bé đã đóng", { n: data.totals.paidCount })}</p></Card>
        <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("Còn nợ")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-rose-700">{formatMoney(data.totals.outstanding, currency)}</p><p className="text-xs text-slate-500">{t("{n} bé chưa đóng", { n: data.totals.unpaidCount })}</p></Card>
      </div>
      {low.length > 0 && (
        <Card className="mb-4 p-4">
          <h2 className="font-semibold">{t("Gói buổi học sắp hết")}</h2>
          <p className="text-xs text-slate-500">{t("Học sinh còn {n} buổi trở xuống. Bán thêm gói ở trang lớp.", { n: LOW_PACKAGE_LESSONS })}</p>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {low.map((r) => (
              <li key={r.enrollment.enrollment_id} className="flex flex-wrap items-center gap-x-3 py-2">
                <span className="font-medium">{r.studentName}</span>
                <Link href={`/admin/courses/${r.enrollment.class_id}`} className="text-brand-700 hover:underline">{r.className}</Link>
                <span className={r.balance.left <= 0 ? "ml-auto font-semibold text-rose-700" : "ml-auto font-semibold text-amber-700"}>{t("còn {n} buổi", { n: r.balance.left })}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="mb-4 p-4">
        <form method="get" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="text-xs font-medium text-slate-600">{t("Tháng")}<input type="month" name="month" defaultValue={month} className="field mt-1" /></label>
          <label className="text-xs font-medium text-slate-600">{t("Lớp")}
            <select name="class" defaultValue={sp.class ?? ""} className="field mt-1">
              <option value="">{t("Tất cả lớp")}</option>
              {data.classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">{t("Trạng thái")}
            <select name="status" defaultValue={status} className="field mt-1">
              <option value="">{t("Tất cả")}</option>
              <option value="unpaid">{t("Chưa đóng")}</option>
              <option value="paid">{t("Đã đóng")}</option>
            </select>
          </label>
          <div className="flex items-end"><button className={buttonClass("secondary", "w-full")}>{t("Lọc")}</button></div>
        </form>
      </Card>
      <BillingTable
        items={data.items.map((i) => ({ ...i.invoice, studentName: i.studentName, className: i.className, parentPhone: i.parentPhone, memo: i.memo, qrUrl: i.qrUrl, message: i.message, lines: i.lines }))}
        pay={{ country, currency: data.currency, ownQr: data.ownQrImage, instructions: data.paymentInstructions }}
        emptyText={data.totals.count === 0 ? t("Chưa có hóa đơn tháng {m}. Bấm \"Tạo bảng thu phí\" để tạo cho tất cả học sinh đang học.", { m: mm }) : t("Không có hóa đơn phù hợp bộ lọc.")}
      />
    </>
  );
}
