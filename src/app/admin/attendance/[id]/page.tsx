import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor, services } from "@/lib/session";
import { NotFoundError } from "@/lib/repositories/driver";
import { Card, PageHeader, Badge } from "@/components/ui";
import { ApprovalBadge, GpsBadge, formatDistance } from "@/components/status";
import { formatMinutes, vnDateTime, vnTime } from "@/lib/domain/time";
import { CorrectionForm, ReviewForms } from "./forms";
import type { Attendance } from "@/lib/domain/types";

export const metadata = { title: "Attendance detail" };

function GpsBlock({ label, ts, lat, lng, acc, dist, status }: { label: string; ts: string; lat: number | null; lng: number | null; acc: number | null; dist: number | null; status: Attendance["clock_in_status"] }) {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{ts ? vnTime(ts) : "—"}</p>
      {ts && <p className="text-xs text-slate-500">{vnDateTime(ts)} (server time, Vietnam)</p>}
      <div className="mt-3 space-y-1 text-sm">
        <div><GpsBadge status={status} /></div>
        {dist != null && <p>Distance from school: <strong>{formatDistance(dist)}</strong></p>}
        {acc != null && <p>GPS accuracy: ±{acc} m</p>}
        {lat != null && lng != null && (
          <p className="tabular-nums text-slate-600">
            {lat.toFixed(6)}, {lng.toFixed(6)}{" "}
            <a className="font-medium text-brand-700 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}>Map ↗</a>
          </p>
        )}
      </div>
    </div>
  );
}

export default async function AttendanceDetail({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor("attendance:manage");
  const { id } = await params;
  let d;
  try {
    d = await services().attendance.detail(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const r = d.record;
  const userName = (uid: string) => {
    if (uid === "system") return "System";
    const u = d.users.find((x) => x.user_id === uid);
    return u ? u.username : uid;
  };
  const isOwn = r.staff_id === actor.staff_id && actor.role !== "principal";
  return (
    <>
      <PageHeader
        title={d.staff?.full_name ?? r.staff_id}
        subtitle={<>Attendance on {r.attendance_date} · ID {r.attendance_id} · {r.source === "manual" ? "Added manually" : "Self clock-in"}</>}
        actions={<Link href="/admin/attendance" className="text-sm font-medium text-brand-700">← Back to list</Link>}
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <ApprovalBadge status={r.approval_status} />
              <span className="text-sm text-slate-600">Total: <strong>{formatMinutes(r.total_working_minutes)}</strong></span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <GpsBlock label="Clock in" ts={r.clock_in_timestamp} lat={r.clock_in_latitude} lng={r.clock_in_longitude} acc={r.clock_in_accuracy} dist={r.clock_in_distance} status={r.clock_in_status} />
              <GpsBlock label="Clock out" ts={r.clock_out_timestamp} lat={r.clock_out_latitude} lng={r.clock_out_longitude} acc={r.clock_out_accuracy} dist={r.clock_out_distance} status={r.clock_out_status} />
            </div>
            {r.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><strong>Notes:</strong> {r.notes}</p>}
            <p className="mt-3 text-xs text-slate-500">GPS readings support, but do not prove, where a person was. Use them together with your own knowledge when reviewing.</p>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Audit trail</h2>
            <ol className="space-y-3">
              {d.audit.map((a) => (
                <li key={a.audit_id} className="rounded-lg border border-slate-100 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{a.action.replace(/_/g, " ")}</Badge>
                    <span className="text-slate-600">by <strong>{userName(a.changed_by)}</strong> on {vnDateTime(a.timestamp)}</span>
                  </div>
                  {a.reason && <p className="mt-1">Reason: {a.reason}</p>}
                  {(a.old_value || a.new_value) && a.action !== "create_manual" && (
                    <details className="mt-1 text-xs text-slate-600">
                      <summary className="cursor-pointer">Show values</summary>
                      <div className="mt-1 grid gap-2 md:grid-cols-2">
                        <pre className="overflow-x-auto rounded bg-rose-50 p-2">{pretty(a.old_value)}</pre>
                        <pre className="overflow-x-auto rounded bg-emerald-50 p-2">{pretty(a.new_value)}</pre>
                      </div>
                    </details>
                  )}
                </li>
              ))}
              {d.audit.length === 0 && <li className="text-sm text-slate-500">No audit entries.</li>}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          {isOwn ? (
            <Card className="p-5 text-sm text-slate-600">This is your own attendance. Only the principal can correct or approve it.</Card>
          ) : r.approval_status === "void" ? (
            <Card className="p-5 text-sm text-slate-600">This record was voided as an accidental duplicate and is excluded from hours.</Card>
          ) : (
            <>
              <ReviewForms id={r.attendance_id} status={r.approval_status} hasClockOut={!!r.clock_out_timestamp} />
              <CorrectionForm
                id={r.attendance_id}
                defaults={{ date: r.attendance_date, clockIn: r.clock_in_timestamp ? vnTime(r.clock_in_timestamp) : "", clockOut: r.clock_out_timestamp ? vnTime(r.clock_out_timestamp) : "", approval: r.approval_status, notes: r.notes }}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}

function pretty(json: string) {
  if (!json) return "—";
  try {
    return JSON.stringify(JSON.parse(json), null, 1);
  } catch {
    return json;
  }
}
