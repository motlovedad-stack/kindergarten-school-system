import { requirePageActor, services } from "@/lib/session";
import { Card } from "@/components/ui";
import { ApprovalBadge, GpsBadge } from "@/components/status";
import { formatMinutes, vnLongDate, vnTime } from "@/lib/domain/time";
import { summarizeHours } from "@/lib/domain/payroll";
import { monthStart } from "@/lib/domain/time";

export const metadata = { title: "My history" };

export default async function MyHistory() {
  const actor = await requirePageActor("attendance:self");
  const d = await services().attendance.myDashboard(actor);
  const month = summarizeHours(d.records.filter((r) => r.attendance_date >= monthStart(d.today)));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">My attendance history</h1>
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">This month</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatMinutes(month.totalMinutes)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">Approved</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">{formatMinutes(month.approvedMinutes)}</p>
        </Card>
      </div>
      <p className="text-xs text-slate-500">Only administrators can correct attendance. If something is wrong, contact the school office.</p>
      <Card>
        <ul className="divide-y divide-slate-100">
          {d.records.slice(0, 100).map((r) => (
            <li key={r.attendance_id} className="space-y-1.5 px-4 py-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{vnLongDate(r.clock_in_timestamp)}</p>
                <span className="text-sm font-semibold tabular-nums">{formatMinutes(r.total_working_minutes)}</span>
              </div>
              <p className="text-xs text-slate-500">
                In {vnTime(r.clock_in_timestamp)} · Out {r.clock_out_timestamp ? vnTime(r.clock_out_timestamp) : "—"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <GpsBadge status={r.clock_in_status} distance={r.clock_in_distance} />
                {r.clock_out_status && <GpsBadge status={r.clock_out_status} distance={r.clock_out_distance} />}
                <ApprovalBadge status={r.approval_status} />
              </div>
            </li>
          ))}
          {d.records.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">No attendance yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
