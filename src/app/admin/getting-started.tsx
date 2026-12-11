import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui";
import type { Repositories } from "@/lib/repositories/types";
import { paymentConfigured } from "@/lib/domain/billing";

/**
 * First steps for a new school, shown on the overview until they are done:
 * the school's location (for clock-in), how parents pay (VietQR or the center's own QR), classes, staff and students.
 */
export async function GettingStarted({ repos }: { repos: Repositories }) {
  const t = await getT();
  const [settings, classes, staff, students] = await Promise.all([repos.settings.get(), repos.classes.list(), repos.staff.list(), repos.students.list()]);
  const steps = [
    { done: settings.school_latitude != null && settings.school_longitude != null, href: "/admin/settings", label: t("Đặt vị trí trường để nhân sự chấm công bằng GPS") },
    settings.payment_method === "own_qr"
      ? { done: paymentConfigured(settings), href: "/admin/settings", label: t("Thêm ảnh mã QR hoặc hướng dẫn thanh toán của trường") }
      : { done: !!settings.bank_account_no, href: "/admin/settings", label: t("Nhập tài khoản ngân hàng để in mã VietQR trên phiếu thu") },
    { done: classes.length > 0, href: "/admin/classes", label: t("Tạo lớp học và học phí") },
    { done: staff.filter((s) => s.employment_status === "active").length > 1, href: "/admin/staff/new", label: t("Thêm giáo viên và nhân sự") },
    { done: students.length > 0, href: "/admin/students", label: t("Thêm học sinh") },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;
  return (
    <Card className="mb-6 border-brand-200 bg-brand-50/40 p-5">
      <h2 className="font-semibold text-slate-900">{t("Bắt đầu với trường của bạn")}</h2>
      <p className="mb-3 text-sm text-slate-600">{t("Còn {n} bước để trường sẵn sàng.", { n: left })}</p>
      <ol className="space-y-2 text-sm">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span aria-hidden className={s.done ? "text-emerald-600" : "text-slate-400"}>{s.done ? "✓" : "○"}</span>
            {s.done ? <span className="text-slate-500 line-through">{s.label}</span> : <Link href={s.href} className="font-medium text-brand-700 hover:underline">{s.label}</Link>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
