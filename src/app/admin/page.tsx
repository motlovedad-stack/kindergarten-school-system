import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, Table, EmptyState, LinkButton, Badge } from "@/components/ui";
import { GpsBadge } from "@/components/status";
import { formatMinutes, vnLongDate, vnTime } from "@/lib/domain/time";
import { isOpen } from "@/lib/domain/attendance-rules";

export const metadata = { title: "Overview" };

function Stat({ label, value, tone = "slate", href }: { label: string; value: number | string; tone?: "slate" | "green" | "amber" | "red" | "blue"; href?: string }) {
  const color = { slate: "text-slate-900", green: "text-emerald-700", amber: "text-amber-700", red: "text-rose-700", blue: "text-sky-700" }[tone];
  const body = (
    <Card className="h-full p-4 transition hover:border-brand-200">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-bold tabular-nums ${color}`}>{value}</p>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default async function AdminOverview() {
  const actor = await requirePageActor("attendance:manage");
  const o = await services().attendance.todayOverview(actor);
  const name = new Map(o.staff.map((s) => [s.staff_id, s.full_name]));
  const review = [...o.missingClockOuts, ...o.pendingReview.filter((r) => !o.missingClockOuts.includes(r))]
    .sort((a, b) => b.attendance_date.localeCompare(a.attendance_date))
    .slice(0, 10);
  return (
    <>
      <PageHeader title="Today's attendance" subtitle={vnLongDate()} actions={<LinkButton href="/admin/attendance" variant="secondary">All attendance</LinkButton>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Active staff" value={o.total} />
        <Stat label="Working now" value={o.working.length} tone="green" />
        <Stat label="Not clocked in" value={o.notIn.length} tone="slate" />
        <Stat label="Clocked out" value={o.clockedOut.length} tone="blue" />
        <Stat label="Late arrivals" value={o.late ? o.late.length : "–"} tone="amber" href={o.late ? undefined : "/admin/settings"} />
        <Stat label="Missing clock-outs" value={o.missingClockOuts.length} tone="red" href="/admin/attendance?status=missing_clock_out" />
        <Stat label="GPS exceptions" value={o.gpsExceptions.length} tone="amber" href="/admin/attendance?gps=flagged&approval=pending" />
      </div>
      {!o.late && <p className="mt-2 text-xs text-slate-500">Late arrivals are counted once a work start time is set in Settings.</p>}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="font-semibold">Needs review</h2>
            <Link href="/admin/attendance?approval=pending" className="text-sm font-medium text-brand-700">See all</Link>
          </div>
          {review.length === 0 ? (
            <EmptyState>Nothing to review. 🎉</EmptyState>
          ) : (
            <Table>
              <thead><tr><th>Staff</th><th>Date</th><th>Issue</th><th></th></tr></thead>
              <tbody>
                {review.map((r) => (
                  <tr key={r.attendance_id}>
                    <td className="font-medium">{name.get(r.staff_id) ?? r.staff_id}</td>
                    <td className="whitespace-nowrap">{r.attendance_date}</td>
                    <td>{isOpen(r) ? <Badge tone="red">Missing clock-out</Badge> : <div className="flex flex-wrap gap-1"><GpsBadge status={r.clock_in_status} /><GpsBadge status={r.clock_out_status} /></div>}</td>
                    <td className="text-right"><Link href={`/admin/attendance/${r.attendance_id}`} className="font-medium text-brand-700">Review</Link></td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">Today</h2></div>
          <Table>
            <thead><tr><th>Staff</th><th>In</th><th>Out</th><th>Hours</th><th>GPS</th></tr></thead>
            <tbody>
              {o.todays.map((r) => (
                <tr key={r.attendance_id}>
                  <td className="font-medium"><Link href={`/admin/attendance/${r.attendance_id}`} className="hover:underline">{name.get(r.staff_id)}</Link></td>
                  <td className="tabular-nums">{vnTime(r.clock_in_timestamp)}</td>
                  <td className="tabular-nums">{r.clock_out_timestamp ? vnTime(r.clock_out_timestamp) : <Badge tone="green">Working</Badge>}</td>
                  <td className="tabular-nums">{formatMinutes(r.total_working_minutes)}</td>
                  <td><GpsBadge status={r.clock_in_status} distance={r.clock_in_distance} /></td>
                </tr>
              ))}
              {o.notIn.map((s) => (
                <tr key={s.staff_id} className="text-slate-400">
                  <td>{s.full_name}</td><td colSpan={4}>Not clocked in</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </>
  );
}
