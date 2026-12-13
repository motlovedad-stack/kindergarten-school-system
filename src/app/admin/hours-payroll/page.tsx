import { getT } from "@/lib/i18n/server";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card, PageHeader, Table, buttonClass, Badge, EmptyState } from "@/components/ui";
import { formatMinutes, monthStart, schoolDate, schoolDateTime } from "@/lib/domain/time";
import { formatMoney } from "@/lib/domain/locale";
import { GenerateButton } from "./generate";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Giờ công & Lương") };
}

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("payroll:view");
  const { timeZone: tz, currency } = await schoolLocale(actor.school_id);
  const sp = await searchParams;
  const today = schoolDate(new Date(), tz);
  const from = sp.from ?? monthStart(today);
  const to = sp.to ?? today;
  const svc = services(actor).payroll;
  let lines: Awaited<ReturnType<typeof svc.preview>> = [];
  let error = "";
  try {
    lines = await svc.preview(actor, from, to);
  } catch (e) {
    error = e instanceof Error ? e.message : t("Khoảng ngày không hợp lệ");
  }
  const [overview, history, allStaff, courses] = await Promise.all([svc.hoursOverview(actor), svc.history(actor), services(actor).repos.staff.list(), services(actor).courses.enabled()]);
  const totals = lines.reduce((t, l) => ({ approved: t.approved + l.hours.approvedMinutes, total: t.total + l.hours.totalMinutes, pending: t.pending + l.hours.pendingRecords, salary: t.salary + l.estimatedSalary, lessons: t.lessons + l.sessionsCount, lessonPay: t.lessonPay + l.sessionPay }), { approved: 0, total: 0, pending: 0, salary: 0, lessons: 0, lessonPay: 0 });
  const PAY_TYPE_LABEL = { hourly: t("theo giờ"), per_session: t("theo buổi"), both: t("giờ + buổi") };
  const names = new Map(allStaff.map((s) => [s.staff_id, s.full_name]));
  return (
    <>
      <PageHeader title={t("Giờ công & Lương")} subtitle={courses ? t("Lương ước tính = giờ đã duyệt × lương theo giờ + số buổi đã dạy × lương mỗi buổi. Chưa tính thuế và bảo hiểm.") : t("Lương ước tính = giờ đã duyệt × lương theo giờ. Chưa tính thuế và bảo hiểm.")} />

      <Card className="mb-6">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">{t("Tổng quan giờ công")}</h2><p className="text-xs text-slate-500">{t("Các ca đã xong (đã duyệt + chờ duyệt). Hôm nay, tuần này (từ thứ Hai) và tháng này.")}</p></div>
        <Table>
          <thead><tr><th>{t("Nhân sự")}</th><th>{t("Hôm nay")}</th><th>{t("Tuần này")}</th><th>{t("Tháng này")}</th><th>{t("Đã duyệt (tháng)")}</th><th>{t("Chờ duyệt")}</th></tr></thead>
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
          <div><h2 className="font-semibold">{t("Bảng lương")}</h2><p className="text-xs text-slate-500">{t("Chọn kỳ, kiểm tra bản ghi chờ duyệt rồi lưu bảng lương.")}</p></div>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-slate-600">{t("Từ ngày")}<input type="date" name="from" defaultValue={from} className="field mt-1" /></label>
            <label className="text-xs font-medium text-slate-600">{t("Đến ngày")}<input type="date" name="to" defaultValue={to} className="field mt-1" /></label>
            <button className={buttonClass("secondary")}>{t("Tính")}</button>
          </form>
        </div>
        {error ? <p className="p-4 text-sm text-rose-600">{error}</p> : lines.length === 0 ? <EmptyState>{t("Không có giờ công trong kỳ này.")}</EmptyState> : (
          <>
            <Table>
              <thead><tr><th>{t("Nhân sự")}</th><th>{t("Số ngày")}</th><th>{t("Tổng giờ")}</th><th>{t("Giờ đã duyệt")}</th><th>{t("Chờ duyệt")}</th><th>{t("Lương/giờ")}</th>{courses && <><th>{t("Buổi đã dạy")}</th><th>{t("Lương theo buổi")}</th></>}<th>{t("Lương ước tính")}</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.staff.staff_id}>
                    <td className="font-medium">{l.staff.full_name}{l.staff.employment_status === "inactive" && <span className="ml-1"><Badge>{t("đã nghỉ")}</Badge></span>}</td>
                    <td className="tabular-nums">{l.hours.days}</td>
                    <td className="tabular-nums">{formatMinutes(l.hours.totalMinutes)}</td>
                    <td className="tabular-nums font-semibold text-emerald-700">{formatMinutes(l.hours.approvedMinutes)}</td>
                    <td>{l.hours.pendingRecords ? <a href={`/admin/attendance?staff=${l.staff.staff_id}&from=${from}&to=${to}&approval=pending`}><Badge tone="amber">{t("{n} cần duyệt", { n: l.hours.pendingRecords })}</Badge></a> : "–"}</td>
                    <td className="tabular-nums">{formatMoney(l.staff.hourly_rate, currency)}{courses && <div className="text-xs text-slate-500">{PAY_TYPE_LABEL[l.staff.pay_type ?? "hourly"]}</div>}</td>
                    {courses && <><td className="tabular-nums">{l.sessionsCount || "–"}</td><td className="tabular-nums">{l.sessionPay ? formatMoney(l.sessionPay, currency) : "–"}</td></>}
                    <td className="tabular-nums font-semibold">{formatMoney(l.estimatedSalary, currency)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td>{t("Tổng")}</td><td></td>
                  <td className="tabular-nums">{formatMinutes(totals.total)}</td>
                  <td className="tabular-nums">{formatMinutes(totals.approved)}</td>
                  <td>{totals.pending || "–"}</td><td></td>
                  {courses && <><td className="tabular-nums">{totals.lessons || "–"}</td><td className="tabular-nums">{formatMoney(totals.lessonPay, currency)}</td></>}
                  <td className="tabular-nums">{formatMoney(totals.salary, currency)}</td>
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
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">{t("Bảng lương đã lưu")}</h2></div>
        {history.length === 0 ? <EmptyState>{t("Chưa lưu bảng lương nào.")}</EmptyState> : (
          <Table>
            <thead><tr><th>{t("Ngày tạo")}</th><th>{t("Kỳ")}</th><th>{t("Nhân sự")}</th><th>{t("Giờ đã duyệt")}</th><th>{t("Lương/giờ")}</th>{courses && <><th>{t("Buổi đã dạy")}</th><th>{t("Lương theo buổi")}</th></>}<th>{t("Ước tính")}</th></tr></thead>
            <tbody>
              {history.slice(0, 100).map((p) => (
                <tr key={p.payroll_id}>
                  <td className="whitespace-nowrap">{schoolDateTime(p.generated_at, tz)}</td>
                  <td className="whitespace-nowrap">{p.period_start} → {p.period_end}</td>
                  <td>{names.get(p.staff_id) ?? p.staff_id}</td>
                  <td className="tabular-nums">{formatMinutes(p.approved_minutes)}</td>
                  <td className="tabular-nums">{formatMoney(p.hourly_rate, currency)}</td>
                  {courses && <><td className="tabular-nums">{p.sessions_count || "–"}</td><td className="tabular-nums">{p.session_pay ? formatMoney(p.session_pay, currency) : "–"}</td></>}
                  <td className="tabular-nums">{formatMoney(p.estimated_salary, currency)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
