import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, Table, EmptyState, LinkButton, Badge, buttonClass } from "@/components/ui";
import { ApprovalBadge, GpsBadge } from "@/components/status";
import { formatMinutes, vnDate, addDays, vnTime } from "@/lib/domain/time";
import { displayStatus } from "@/lib/domain/attendance-rules";
import { GPS_STATUSES } from "@/lib/domain/types";
import { GPS_STATUS_LABEL } from "@/lib/domain/geo";

export const metadata = { title: "Chấm công NV" };

type SP = Record<string, string | undefined>;

export default async function AttendancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requirePageActor("attendance:manage");
  const sp = await searchParams;
  const today = vnDate();
  const f = {
    from: sp.from ?? addDays(today, -30),
    to: sp.to ?? today,
    staffId: sp.staff || undefined,
    status: sp.status || undefined,
    gps: sp.gps || undefined,
    approval: sp.approval || undefined,
  };
  const svc = services();
  const [rows, staff] = await Promise.all([svc.attendance.list(actor, f), svc.repos.staff.list()]);
  const name = new Map(staff.map((s) => [s.staff_id, s.full_name]));
  const qs = new URLSearchParams(Object.entries({ from: f.from, to: f.to, staff: f.staffId ?? "", status: f.status ?? "", gps: f.gps ?? "", approval: f.approval ?? "" }).filter(([, v]) => v)).toString();
  const shown = rows.slice(0, 500);
  return (
    <>
      <PageHeader
        title="Chấm công nhân sự"
        subtitle={`${rows.length} bản ghi`}
        actions={
          <>
            <a href={`/api/attendance/export?format=csv&${qs}`} className={buttonClass("secondary")}>Xuất CSV</a>
            <a href={`/api/attendance/export?format=xlsx&${qs}`} className={buttonClass("secondary")}>Xuất Excel</a>
            <LinkButton href="/admin/attendance/new">+ Thêm chấm công bị thiếu</LinkButton>
          </>
        }
      />
      <Card className="mb-4 p-4">
        <form className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7" method="get">
          <label className="text-xs font-medium text-slate-600">Từ ngày<input type="date" name="from" defaultValue={f.from} className="field mt-1" /></label>
          <label className="text-xs font-medium text-slate-600">Đến ngày<input type="date" name="to" defaultValue={f.to} className="field mt-1" /></label>
          <label className="text-xs font-medium text-slate-600">Nhân sự
            <select name="staff" defaultValue={f.staffId ?? ""} className="field mt-1">
              <option value="">Tất cả</option>
              {staff.sort((a, b) => a.full_name.localeCompare(b.full_name)).map((s) => <option key={s.staff_id} value={s.staff_id}>{s.full_name}{s.employment_status === "inactive" ? " (đã nghỉ)" : ""}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">Trạng thái
            <select name="status" defaultValue={f.status ?? ""} className="field mt-1">
              <option value="">Tất cả</option>
              <option value="working">Đang làm</option>
              <option value="completed">Hoàn thành</option>
              <option value="missing_clock_out">Quên chấm ra</option>
              <option value="rejected">Từ chối</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">GPS
            <select name="gps" defaultValue={f.gps ?? ""} className="field mt-1">
              <option value="">Tất cả</option>
              <option value="flagged">Có ngoại lệ</option>
              <option value="verified">Đã xác minh</option>
              {GPS_STATUSES.filter((g) => g !== "verified").map((g) => <option key={g} value={g}>{GPS_STATUS_LABEL[g]}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">Duyệt
            <select name="approval" defaultValue={f.approval ?? ""} className="field mt-1">
              <option value="">Tất cả (trừ bản hủy)</option>
              <option value="pending">Chờ duyệt</option>
              <option value="approved">Đã duyệt</option>
              <option value="rejected">Từ chối</option>
              <option value="void">Bản trùng đã hủy</option>
            </select>
          </label>
          <div className="flex items-end gap-2">
            <button className={buttonClass("primary", "w-full")}>Lọc</button>
            <Link href="/admin/attendance" className={buttonClass("ghost")}>Đặt lại</Link>
          </div>
        </form>
      </Card>
      <Card>
        {rows.length === 0 ? (
          <EmptyState>Không có bản ghi phù hợp.</EmptyState>
        ) : (
          <Table>
            <thead>
              <tr><th>Nhân sự</th><th>Ngày</th><th>Giờ vào</th><th>Giờ ra</th><th>Tổng giờ</th><th>GPS</th><th>Duyệt</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const st = displayStatus(r, today);
                return (
                  <tr key={r.attendance_id}>
                    <td className="font-medium">{name.get(r.staff_id) ?? r.staff_id}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.attendance_date}</td>
                    <td className="tabular-nums">{vnTime(r.clock_in_timestamp)}</td>
                    <td className="tabular-nums">
                      {r.clock_out_timestamp ? vnTime(r.clock_out_timestamp) : st === "working" ? <Badge tone="green">Đang làm</Badge> : <Badge tone="red">Thiếu</Badge>}
                    </td>
                    <td className="tabular-nums">{formatMinutes(r.total_working_minutes)}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <GpsBadge status={r.clock_in_status} distance={r.clock_in_distance} />
                        {r.clock_out_status && r.clock_out_status !== r.clock_in_status && <GpsBadge status={r.clock_out_status} distance={r.clock_out_distance} />}
                      </div>
                    </td>
                    <td><ApprovalBadge status={r.approval_status} /></td>
                    <td className="text-right"><Link href={`/admin/attendance/${r.attendance_id}`} className="font-medium text-brand-700">Mở</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {rows.length > shown.length && <p className="px-4 py-3 text-xs text-slate-500">Đang hiển thị 500 bản ghi đầu. Thu hẹp ngày hoặc xuất file để xem đầy đủ.</p>}
      </Card>
    </>
  );
}
