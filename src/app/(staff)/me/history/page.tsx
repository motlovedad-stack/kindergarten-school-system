import { getLang, getT } from "@/lib/i18n/server";
import { LOCALE } from "@/lib/i18n/core";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card } from "@/components/ui";
import { ApprovalBadge, GpsBadge } from "@/components/status";
import { formatMinutes, schoolLongDate, schoolTime } from "@/lib/domain/time";
import { summarizeHours } from "@/lib/domain/payroll";
import { monthStart } from "@/lib/domain/time";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Lịch sử chấm công") };
}

export default async function MyHistory() {
  const t = await getT();
  const locale = LOCALE[await getLang()];
  const actor = await requirePageActor("attendance:self");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const d = await services(actor).attendance.myDashboard(actor);
  const month = summarizeHours(d.records.filter((r) => r.attendance_date >= monthStart(d.today)));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t("Lịch sử chấm công của tôi")}</h1>
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">{t("Tháng này")}</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{formatMinutes(month.totalMinutes)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">{t("Đã duyệt")}</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">{formatMinutes(month.approvedMinutes)}</p>
        </Card>
      </div>
      <p className="text-xs text-slate-500">{t("Chỉ quản trị viên mới sửa được chấm công. Nếu có sai sót, vui lòng liên hệ văn phòng trường.")}</p>
      <Card>
        <ul className="divide-y divide-slate-100">
          {d.records.slice(0, 100).map((r) => (
            <li key={r.attendance_id} className="space-y-1.5 px-4 py-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{schoolLongDate(r.clock_in_timestamp, locale, tz)}</p>
                <span className="text-sm font-semibold tabular-nums">{formatMinutes(r.total_working_minutes)}</span>
              </div>
              <p className="text-xs text-slate-500">
                {t("Vào")} {schoolTime(r.clock_in_timestamp, tz)} · {t("Ra")} {r.clock_out_timestamp ? schoolTime(r.clock_out_timestamp, tz) : "—"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                <GpsBadge status={r.clock_in_status} distance={r.clock_in_distance} />
                {r.clock_out_status && <GpsBadge status={r.clock_out_status} distance={r.clock_out_distance} />}
                <ApprovalBadge status={r.approval_status} />
              </div>
            </li>
          ))}
          {d.records.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">{t("Chưa có dữ liệu chấm công.")}</li>}
        </ul>
      </Card>
    </div>
  );
}
