import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { NotFoundError } from "@/lib/repositories/driver";
import { Card, PageHeader, Badge } from "@/components/ui";
import { ApprovalBadge, GpsBadge, formatDistance } from "@/components/status";
import { formatMinutes, schoolDateTime, schoolTime } from "@/lib/domain/time";
import { CorrectionForm, ReviewForms } from "./forms";
import type { Attendance } from "@/lib/domain/types";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Chi tiết chấm công") };
}

async function GpsBlock({ label, ts, lat, lng, acc, dist, status, tz }: { label: string; ts: string; lat: number | null; lng: number | null; acc: number | null; dist: number | null; status: Attendance["clock_in_status"]; tz: string }) {
  const t = await getT();
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{ts ? schoolTime(ts, tz) : "—"}</p>
      {ts && <p className="text-xs text-slate-500">{schoolDateTime(ts, tz)} {t("(giờ của trường)")}</p>}
      <div className="mt-3 space-y-1 text-sm">
        <div><GpsBadge status={status} /></div>
        {dist != null && <p>{t("Cách trường:")} <strong>{formatDistance(dist)}</strong></p>}
        {acc != null && <p>{t("Sai số GPS")}: ±{acc} m</p>}
        {lat != null && lng != null && (
          <p className="tabular-nums text-slate-600">
            {lat.toFixed(6)}, {lng.toFixed(6)}{" "}
            <a className="font-medium text-brand-700 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}>{t("Bản đồ ↗")}</a>
          </p>
        )}
      </div>
    </div>
  );
}

export default async function AttendanceDetail({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const actor = await requirePageActor("attendance:manage");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const { id } = await params;
  let d;
  try {
    d = await services(actor).attendance.detail(actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const r = d.record;
  const userName = (uid: string) => {
    if (uid === "system") return t("Hệ thống");
    const u = d.users.find((x) => x.user_id === uid);
    return u ? u.username : uid;
  };
  const isOwn = r.staff_id === actor.staff_id && actor.role !== "principal";
  return (
    <>
      <PageHeader
        title={d.staff?.full_name ?? r.staff_id}
        subtitle={<>Chấm công ngày {r.attendance_date} · Mã {r.attendance_id} · {r.source === "manual" ? t("Thêm thủ công") : t("Tự chấm công")}</>}
        actions={<Link href="/admin/attendance" className="text-sm font-medium text-brand-700">{t("← Về danh sách")}</Link>}
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <ApprovalBadge status={r.approval_status} />
              <span className="text-sm text-slate-600">{t("Tổng:")} <strong>{formatMinutes(r.total_working_minutes)}</strong></span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <GpsBlock label={t("Giờ vào")} ts={r.clock_in_timestamp} lat={r.clock_in_latitude} lng={r.clock_in_longitude} acc={r.clock_in_accuracy} dist={r.clock_in_distance} status={r.clock_in_status} tz={tz} />
              <GpsBlock label={t("Giờ ra")} ts={r.clock_out_timestamp} lat={r.clock_out_latitude} lng={r.clock_out_longitude} acc={r.clock_out_accuracy} dist={r.clock_out_distance} status={r.clock_out_status} tz={tz} />
            </div>
            {r.notes && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><strong>{t("Ghi chú:")}</strong> {r.notes}</p>}
            <p className="mt-3 text-xs text-slate-500">{t("GPS chỉ hỗ trợ, không chứng minh chắc chắn vị trí của một người. Hãy kết hợp với hiểu biết thực tế khi duyệt.")}</p>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-semibold">{t("Nhật ký thay đổi")}</h2>
            <ol className="space-y-3">
              {d.audit.map((a) => (
                <li key={a.audit_id} className="rounded-lg border border-slate-100 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="blue">{a.action.replace(/_/g, " ")}</Badge>
                    <span className="text-slate-600">{t("bởi")} <strong>{userName(a.changed_by)}</strong> lúc {schoolDateTime(a.timestamp, tz)}</span>
                  </div>
                  {a.reason && <p className="mt-1">{t("Lý do")}: {a.reason}</p>}
                  {(a.old_value || a.new_value) && a.action !== "create_manual" && (
                    <details className="mt-1 text-xs text-slate-600">
                      <summary className="cursor-pointer">{t("Xem giá trị")}</summary>
                      <div className="mt-1 grid gap-2 md:grid-cols-2">
                        <pre className="overflow-x-auto rounded bg-rose-50 p-2">{pretty(a.old_value)}</pre>
                        <pre className="overflow-x-auto rounded bg-emerald-50 p-2">{pretty(a.new_value)}</pre>
                      </div>
                    </details>
                  )}
                </li>
              ))}
              {d.audit.length === 0 && <li className="text-sm text-slate-500">{t("Chưa có nhật ký.")}</li>}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          {isOwn ? (
            <Card className="p-5 text-sm text-slate-600">{t("Đây là chấm công của chính bạn. Chỉ hiệu trưởng mới sửa hoặc duyệt được.")}</Card>
          ) : r.approval_status === "void" ? (
            <Card className="p-5 text-sm text-slate-600">{t("Bản ghi này đã bị hủy do trùng lặp và không tính giờ.")}</Card>
          ) : (
            <>
              <ReviewForms id={r.attendance_id} status={r.approval_status} hasClockOut={!!r.clock_out_timestamp} />
              <CorrectionForm
                id={r.attendance_id}
                defaults={{ date: r.attendance_date, clockIn: r.clock_in_timestamp ? schoolTime(r.clock_in_timestamp, tz) : "", clockOut: r.clock_out_timestamp ? schoolTime(r.clock_out_timestamp, tz) : "", approval: r.approval_status, notes: r.notes }}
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
