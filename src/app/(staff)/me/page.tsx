import { requirePageActor, services } from "@/lib/session";
import { ClockPanel } from "./clock-panel";
import { Card } from "@/components/ui";
import { ApprovalBadge, GpsBadge } from "@/components/status";
import { formatMinutes, vnLongDate, vnTime } from "@/lib/domain/time";
import Link from "next/link";

export const metadata = { title: "Today" };

export default async function TeacherDashboard() {
  const actor = await requirePageActor("attendance:self");
  const d = await services().attendance.myDashboard(actor);
  const initials = actor.full_name.split(" ").filter(Boolean).slice(-2).map((p) => p[0]).join("").toUpperCase();
  const staff = await services().repos.staff.findById(actor.staff_id);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {staff?.profile_picture_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={staff.profile_picture_url} alt="" className="h-12 w-12 rounded-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-800">{initials}</div>
        )}
        <div>
          <p className="text-sm text-slate-500">Hello,</p>
          <p className="text-lg font-bold leading-tight text-slate-900">{actor.full_name}</p>
        </div>
      </div>

      <ClockPanel
        todayLabel={vnLongDate()}
        active={d.active ? { clockIn: d.active.clock_in_timestamp, gpsStatus: d.active.clock_in_status } : null}
        completedMinutesToday={d.completedMinutesToday}
        schoolConfigured={d.settings.school_latitude != null}
      />

      {d.missingClockOuts.length > 0 && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          You forgot to clock out on {d.missingClockOuts.map((r) => r.attendance_date).join(", ")}. Please tell an administrator your
          finishing time so they can correct it.
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold">Recent attendance</h2>
          <Link href="/me/history" className="text-sm font-medium text-brand-700">See all</Link>
        </div>
        {d.history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">No attendance yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {d.history.slice(0, 7).map((r) => (
              <li key={r.attendance_id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{vnLongDate(r.clock_in_timestamp)}</p>
                  <p className="text-xs text-slate-500">
                    {vnTime(r.clock_in_timestamp)} – {r.clock_out_timestamp ? vnTime(r.clock_out_timestamp) : "…"}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-sm font-semibold tabular-nums">{formatMinutes(r.total_working_minutes)}</span>
                  {r.clock_out_timestamp ? <ApprovalBadge status={r.approval_status} /> : <GpsBadge status={r.clock_in_status} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
