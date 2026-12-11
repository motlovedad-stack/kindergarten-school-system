import { getLang, getT } from "@/lib/i18n/server";
import { LOCALE } from "@/lib/i18n/core";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { can } from "@/lib/domain/permissions";
import { Card, PageHeader, Table, Badge, EmptyState } from "@/components/ui";
import { schoolDate, schoolLongDate, schoolTime } from "@/lib/domain/time";
import { formatMoney } from "@/lib/domain/locale";
import { isOpen } from "@/lib/domain/attendance-rules";
import { GettingStarted } from "./getting-started";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Tổng quan") };
}

function BlockTitle({ children, href, linkText }: { children: React.ReactNode; href?: string; linkText?: string }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
      <h2 className="font-semibold">{children}</h2>
      {href && <Link href={href} className="text-sm font-medium text-brand-700">{linkText}</Link>}
    </div>
  );
}

function Metric({ label, value, sub, tone = "text-slate-900" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export default async function AdminOverview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("student_attendance:take");
  const { timeZone: tz, currency } = await schoolLocale(actor.school_id);
  if (!can(actor.role, "billing:manage")) redirect("/admin/student-attendance");
  const sp = await searchParams;
  const today = schoolDate(new Date(), tz);
  const month = today.slice(0, 7);
  const svc = services(actor);
  const [head, money, staff] = await Promise.all([
    svc.studentAttendance.dailySummary(actor, today),
    svc.billing.list(actor, { month }),
    svc.attendance.todayOverview(actor),
  ]);
  const pct = head.total ? Math.round((head.present / head.total) * 100) : 0;
  const showAbsent = sp.absent === "1";
  const byStaff = new Map<string, typeof staff.todays>();
  for (const r of staff.todays) byStaff.set(r.staff_id, [...(byStaff.get(r.staff_id) ?? []), r]);
  const staffRows = staff.staff
    .filter((s) => s.employment_status === "active")
    .map((s) => {
      const rs = (byStaff.get(s.staff_id) ?? []).sort((a, b) => a.clock_in_timestamp.localeCompare(b.clock_in_timestamp));
      const last = rs[rs.length - 1];
      return { s, first: rs[0], last, working: rs.some(isOpen) };
    })
    .sort((a, b) => a.s.full_name.localeCompare(b.s.full_name, "vi"));

  return (
    <>
      <PageHeader title={t("Tổng quan")} subtitle={schoolLongDate(new Date(), LOCALE[await getLang()], tz)} />
      {can(actor.role, "settings:manage") && <GettingStarted repos={svc.repos} />}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <BlockTitle href="/admin/student-attendance" linkText={t("Điểm danh")}>{t("Sĩ số hôm nay")}</BlockTitle>
          <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Metric label={t("Tổng học sinh")} value={head.total} sub={t("đang học")} />
            <Metric label={t("Có mặt")} value={head.present} tone="text-emerald-700" sub={t("{n}% sĩ số", { n: pct })} />
            <Metric
              label={t("Vắng")}
              value={head.excused + head.unexcused}
              tone="text-rose-700"
              sub={
                <>
                  {t("{a} có phép / {b} không phép", { a: head.excused, b: head.unexcused })}
                  {head.absent.length > 0 && (
                    <> · <Link className="font-medium text-brand-700" href={showAbsent ? "/admin" : "/admin?absent=1#vang"}>{showAbsent ? t("Ẩn danh sách") : t("Xem danh sách")}</Link></>
                  )}
                </>
              }
            />
          </div>
          {head.classesPending.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-800">
              {t("Chưa điểm danh: {classes} ({n} học sinh)", { classes: head.classesPending.map((c) => c.class_name).join(", "), n: head.notTaken })}
            </p>
          )}
          {showAbsent && head.absent.length > 0 && (
            <div id="vang" className="border-t border-slate-100">
              <Table>
                <thead><tr><th>{t("Học sinh")}</th><th>{t("Lớp")}</th><th>{t("Lý do")}</th><th>{t("Ghi chú")}</th></tr></thead>
                <tbody>
                  {head.absent.map((a) => (
                    <tr key={a.student.student_id}>
                      <td className="font-medium">{a.student.full_name}</td>
                      <td>{a.className}</td>
                      <td>{a.status === "excused_absent" ? <Badge tone="amber">{t("Có phép")}</Badge> : <Badge tone="red">{t("Không phép")}</Badge>}</td>
                      <td className="text-slate-500">{a.note || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card>
          <BlockTitle href={`/admin/billing?month=${month}`} linkText={t("Học phí")}>{t("Dòng tiền tháng {m}", { m: `${month.slice(5)}/${month.slice(0, 4)}` })}</BlockTitle>
          <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Metric label={t("Tổng phải thu")} value={formatMoney(money.totals.due, currency)} sub={t("{n} hóa đơn", { n: money.totals.count })} />
            <Metric label={t("Đã thu")} value={formatMoney(money.totals.paid, currency)} tone="text-emerald-700" sub={t("{n} bé đã đóng", { n: money.totals.paidCount })} />
            <Metric
              label={t("Còn nợ")}
              value={formatMoney(money.totals.outstanding, currency)}
              tone="text-rose-700"
              sub={<Link className="font-medium text-brand-700" href={`/admin/billing?month=${month}&status=unpaid`}>{t("{n} bé chưa đóng", { n: money.totals.unpaidCount })} →</Link>}
            />
          </div>
          {money.totals.count === 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-800">
              {t("Chưa tạo bảng thu phí tháng này.")} <Link className="font-semibold underline" href={`/admin/billing?month=${month}`}>{t("Tạo ngay")}</Link>
            </p>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <BlockTitle href="/admin/attendance" linkText={t("Chấm công NV")}>{t("Nhân sự hôm nay")}</BlockTitle>
          {staffRows.length === 0 ? (
            <EmptyState>{t("Chưa có nhân sự.")}</EmptyState>
          ) : (
            <Table>
              <thead><tr><th>{t("Nhân sự")}</th><th>{t("Trạng thái")}</th><th>{t("Giờ vào")}</th><th>{t("Giờ ra")}</th></tr></thead>
              <tbody>
                {staffRows.map(({ s, first, last, working }) => (
                  <tr key={s.staff_id}>
                    <td className="font-medium">{s.full_name}</td>
                    <td>{working ? <Badge tone="green">{t("Đang làm")}</Badge> : first ? <Badge tone="blue">{t("Đã về")}</Badge> : <Badge>{t("Chưa chấm công")}</Badge>}</td>
                    <td className="tabular-nums">{first ? schoolTime(first.clock_in_timestamp, tz) : "–"}</td>
                    <td className="tabular-nums">{last?.clock_out_timestamp && !working ? schoolTime(last.clock_out_timestamp, tz) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
