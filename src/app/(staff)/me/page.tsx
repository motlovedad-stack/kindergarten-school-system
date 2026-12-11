import { getLang, getT } from "@/lib/i18n/server";
import { LOCALE } from "@/lib/i18n/core";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { ClockPanel } from "./clock-panel";
import { Card } from "@/components/ui";
import { ApprovalBadge, GpsBadge } from "@/components/status";
import { formatMinutes, schoolLongDate, schoolTime } from "@/lib/domain/time";
import Link from "next/link";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Hôm nay") };
}

export default async function TeacherDashboard() {
  const t = await getT();
  const locale = LOCALE[await getLang()];
  const actor = await requirePageActor("attendance:self");
  const { timeZone: tz } = await schoolLocale(actor.school_id);
  const d = await services(actor).attendance.myDashboard(actor);
  const initials = actor.full_name.split(" ").filter(Boolean).slice(-2).map((p) => p[0]).join("").toUpperCase();
  const staff = await services(actor).repos.staff.findById(actor.staff_id);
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
          <p className="text-sm text-slate-500">{t("Xin chào,")}</p>
          <p className="text-lg font-bold leading-tight text-slate-900">{actor.full_name}</p>
        </div>
      </div>

      <Link href="/admin/student-attendance" className="flex items-center justify-between rounded-2xl border border-brand-200 bg-brand-50 px-4 py-4 font-semibold text-brand-800 shadow-sm active:scale-[0.99]">
        <span className="flex items-center gap-3"><span className="text-2xl" aria-hidden>✅</span>{t("Điểm danh học sinh")}</span>
        <span aria-hidden>→</span>
      </Link>

      <ClockPanel
        todayLabel={schoolLongDate(new Date(), LOCALE[await getLang()], tz)}
        active={d.active ? { clockIn: d.active.clock_in_timestamp, gpsStatus: d.active.clock_in_status } : null}
        completedMinutesToday={d.completedMinutesToday}
        schoolConfigured={d.settings.school_latitude != null}
        timeZone={tz}
      />

      {d.missingClockOuts.length > 0 && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {t("Bạn quên chấm công ra ngày {dates}. Vui lòng báo giờ về cho quản trị viên để điều chỉnh.", { dates: d.missingClockOuts.map((r) => r.attendance_date).join(", ") })}
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold">{t("Chấm công gần đây")}</h2>
          <Link href="/me/history" className="text-sm font-medium text-brand-700">{t("Xem tất cả")}</Link>
        </div>
        {d.history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">{t("Chưa có dữ liệu chấm công.")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {d.history.slice(0, 7).map((r) => (
              <li key={r.attendance_id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{schoolLongDate(r.clock_in_timestamp, locale, tz)}</p>
                  <p className="text-xs text-slate-500">
                    {schoolTime(r.clock_in_timestamp, tz)} – {r.clock_out_timestamp ? schoolTime(r.clock_out_timestamp, tz) : "…"}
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
