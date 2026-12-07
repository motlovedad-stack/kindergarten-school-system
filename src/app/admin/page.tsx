import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePageActor, services } from "@/lib/session";
import { can } from "@/lib/domain/permissions";
import { Card, PageHeader, Table, Badge, EmptyState } from "@/components/ui";
import { vnDate, vnLongDate, vnTime } from "@/lib/domain/time";
import { formatVnd } from "@/lib/domain/payroll";
import { isOpen } from "@/lib/domain/attendance-rules";

export const metadata = { title: "Tổng quan" };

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
  const actor = await requirePageActor("student_attendance:take");
  if (!can(actor.role, "billing:manage")) redirect("/admin/student-attendance");
  const sp = await searchParams;
  const today = vnDate();
  const month = today.slice(0, 7);
  const svc = services();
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
      <PageHeader title="Tổng quan" subtitle={vnLongDate()} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <BlockTitle href="/admin/student-attendance" linkText="Điểm danh">Sĩ số hôm nay</BlockTitle>
          <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Metric label="Tổng học sinh" value={head.total} sub="đang học" />
            <Metric label="Có mặt" value={head.present} tone="text-emerald-700" sub={`${pct}% sĩ số`} />
            <Metric
              label="Vắng"
              value={head.excused + head.unexcused}
              tone="text-rose-700"
              sub={
                <>
                  {head.excused} có phép / {head.unexcused} không phép
                  {head.absent.length > 0 && (
                    <> · <Link className="font-medium text-brand-700" href={showAbsent ? "/admin" : "/admin?absent=1#vang"}>{showAbsent ? "Ẩn danh sách" : "Xem danh sách"}</Link></>
                  )}
                </>
              }
            />
          </div>
          {head.classesPending.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-800">
              Chưa điểm danh: {head.classesPending.map((c) => c.class_name).join(", ")} ({head.notTaken} học sinh)
            </p>
          )}
          {showAbsent && head.absent.length > 0 && (
            <div id="vang" className="border-t border-slate-100">
              <Table>
                <thead><tr><th>Học sinh</th><th>Lớp</th><th>Lý do</th><th>Ghi chú</th></tr></thead>
                <tbody>
                  {head.absent.map((a) => (
                    <tr key={a.student.student_id}>
                      <td className="font-medium">{a.student.full_name}</td>
                      <td>{a.className}</td>
                      <td>{a.status === "excused_absent" ? <Badge tone="amber">Có phép</Badge> : <Badge tone="red">Không phép</Badge>}</td>
                      <td className="text-slate-500">{a.note || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card>
          <BlockTitle href={`/admin/billing?month=${month}`} linkText="Học phí">Dòng tiền tháng {month.slice(5)}/{month.slice(0, 4)}</BlockTitle>
          <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Metric label="Tổng phải thu" value={formatVnd(money.totals.due)} sub={`${money.totals.count} hóa đơn`} />
            <Metric label="Đã thu" value={formatVnd(money.totals.paid)} tone="text-emerald-700" sub={`${money.totals.paidCount} bé đã đóng`} />
            <Metric
              label="Còn nợ"
              value={formatVnd(money.totals.outstanding)}
              tone="text-rose-700"
              sub={<Link className="font-medium text-brand-700" href={`/admin/billing?month=${month}&status=unpaid`}>{money.totals.unpaidCount} bé chưa đóng →</Link>}
            />
          </div>
          {money.totals.count === 0 && (
            <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-800">
              Chưa tạo bảng thu phí tháng này. <Link className="font-semibold underline" href={`/admin/billing?month=${month}`}>Tạo ngay</Link>
            </p>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <BlockTitle href="/admin/attendance" linkText="Chấm công NV">Nhân sự hôm nay</BlockTitle>
          {staffRows.length === 0 ? (
            <EmptyState>Chưa có nhân sự.</EmptyState>
          ) : (
            <Table>
              <thead><tr><th>Nhân sự</th><th>Trạng thái</th><th>Giờ vào</th><th>Giờ ra</th></tr></thead>
              <tbody>
                {staffRows.map(({ s, first, last, working }) => (
                  <tr key={s.staff_id}>
                    <td className="font-medium">{s.full_name}</td>
                    <td>{working ? <Badge tone="green">Đang làm</Badge> : first ? <Badge tone="blue">Đã về</Badge> : <Badge>Chưa chấm công</Badge>}</td>
                    <td className="tabular-nums">{first ? vnTime(first.clock_in_timestamp) : "–"}</td>
                    <td className="tabular-nums">{last?.clock_out_timestamp && !working ? vnTime(last.clock_out_timestamp) : "–"}</td>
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
