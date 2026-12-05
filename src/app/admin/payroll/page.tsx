import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, Table, buttonClass, Badge, EmptyState } from "@/components/ui";
import { formatMinutes, monthStart, vnDate, vnDateTime } from "@/lib/domain/time";
import { formatVnd } from "@/lib/domain/payroll";
import { GenerateButton } from "./generate";

export const metadata = { title: "Hours & payroll" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor("payroll:view");
  const sp = await searchParams;
  const today = vnDate();
  const from = sp.from ?? monthStart(today);
  const to = sp.to ?? today;
  const svc = services().payroll;
  let lines: Awaited<ReturnType<typeof svc.preview>> = [];
  let error = "";
  try {
    lines = await svc.preview(actor, from, to);
  } catch (e) {
    error = e instanceof Error ? e.message : "Invalid range";
  }
  const [overview, history, allStaff] = await Promise.all([svc.hoursOverview(actor), svc.history(actor), services().repos.staff.list()]);
  const totals = lines.reduce((t, l) => ({ approved: t.approved + l.hours.approvedMinutes, total: t.total + l.hours.totalMinutes, pending: t.pending + l.hours.pendingRecords, salary: t.salary + l.estimatedSalary }), { approved: 0, total: 0, pending: 0, salary: 0 });
  const names = new Map(allStaff.map((s) => [s.staff_id, s.full_name]));
  return (
    <>
      <PageHeader title="Working hours & payroll preparation" subtitle="Estimated gross pay = approved hours × hourly rate. No tax or insurance is calculated." />

      <Card className="mb-6">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">Hours at a glance</h2><p className="text-xs text-slate-500">Completed shifts (approved + pending). Today, this week (from Monday) and this month.</p></div>
        <Table>
          <thead><tr><th>Staff</th><th>Today</th><th>This week</th><th>This month</th><th>Month approved</th><th>Pending records</th></tr></thead>
          <tbody>
            {overview.map((o) => (
              <tr key={o.staff.staff_id}>
                <td className="font-medium">{o.staff.full_name}</td>
                <td className="tabular-nums">{formatMinutes(o.day.totalMinutes)}</td>
                <td className="tabular-nums">{formatMinutes(o.week.totalMinutes)}</td>
                <td className="tabular-nums">{formatMinutes(o.month.totalMinutes)}</td>
                <td className="tabular-nums text-emerald-700">{formatMinutes(o.month.approvedMinutes)}</td>
                <td>{o.month.pendingRecords ? <Badge tone="amber">{o.month.pendingRecords}</Badge> : "–"}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card className="mb-6">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-4 py-3">
          <div><h2 className="font-semibold">Payroll summary</h2><p className="text-xs text-slate-500">Pick a period, check pending records, then save a snapshot.</p></div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-slate-600">From<input type="date" name="from" defaultValue={from} className="field mt-1" /></label>
            <label className="text-xs font-medium text-slate-600">To<input type="date" name="to" defaultValue={to} className="field mt-1" /></label>
            <button className={buttonClass("secondary")}>Calculate</button>
          </form>
        </div>
        {error ? <p className="p-4 text-sm text-rose-600">{error}</p> : lines.length === 0 ? <EmptyState>No hours in this period.</EmptyState> : (
          <>
            <Table>
              <thead><tr><th>Staff</th><th>Days</th><th>Total hours</th><th>Approved hours</th><th>Pending records</th><th>Hourly rate</th><th>Estimated gross</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.staff.staff_id}>
                    <td className="font-medium">{l.staff.full_name}{l.staff.employment_status === "inactive" && <span className="ml-1"><Badge>inactive</Badge></span>}</td>
                    <td className="tabular-nums">{l.hours.days}</td>
                    <td className="tabular-nums">{formatMinutes(l.hours.totalMinutes)}</td>
                    <td className="tabular-nums font-semibold text-emerald-700">{formatMinutes(l.hours.approvedMinutes)}</td>
                    <td>{l.hours.pendingRecords ? <a href={`/admin/attendance?staff=${l.staff.staff_id}&from=${from}&to=${to}&approval=pending`}><Badge tone="amber">{l.hours.pendingRecords} to review</Badge></a> : "–"}</td>
                    <td className="tabular-nums">{formatVnd(l.staff.hourly_rate)}</td>
                    <td className="tabular-nums font-semibold">{formatVnd(l.estimatedSalary)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td>Total</td><td></td>
                  <td className="tabular-nums">{formatMinutes(totals.total)}</td>
                  <td className="tabular-nums">{formatMinutes(totals.approved)}</td>
                  <td>{totals.pending || "–"}</td><td></td>
                  <td className="tabular-nums">{formatVnd(totals.salary)}</td>
                </tr>
              </tbody>
            </Table>
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
              <GenerateButton from={from} to={to} pending={totals.pending} />
            </div>
          </>
        )}
      </Card>

      <Card>
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">Saved summaries</h2></div>
        {history.length === 0 ? <EmptyState>No payroll summaries saved yet.</EmptyState> : (
          <Table>
            <thead><tr><th>Generated</th><th>Period</th><th>Staff</th><th>Approved hours</th><th>Rate</th><th>Estimated</th></tr></thead>
            <tbody>
              {history.slice(0, 100).map((p) => (
                <tr key={p.payroll_id}>
                  <td className="whitespace-nowrap">{vnDateTime(p.generated_at)}</td>
                  <td className="whitespace-nowrap">{p.period_start} → {p.period_end}</td>
                  <td>{names.get(p.staff_id) ?? p.staff_id}</td>
                  <td className="tabular-nums">{formatMinutes(p.approved_minutes)}</td>
                  <td className="tabular-nums">{formatVnd(p.hourly_rate)}</td>
                  <td className="tabular-nums">{formatVnd(p.estimated_salary)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
