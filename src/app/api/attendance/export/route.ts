import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { requireActor, schoolLocale, services } from "@/lib/session";
import { AuthorizationError } from "@/lib/errors";
import { addDays, schoolDate, schoolDateTime } from "@/lib/domain/time";
import { log, errorInfo } from "@/lib/logger";
import { getT } from "@/lib/i18n/server";

const HEADERS = [
  "Mã chấm công", "Mã nhân sự", "Họ tên", "Ngày", "Giờ vào", "Giờ ra", "Tổng phút", "Tổng giờ",
  "GPS lúc vào", "Khoảng cách lúc vào (m)", "Sai số lúc vào (m)", "GPS lúc ra", "Khoảng cách lúc ra (m)",
  "Sai số lúc ra (m)", "Duyệt", "Nguồn", "Ghi chú",
];

/** Neutralises spreadsheet formula injection in exported text cells. */
function safe(v: string | number | null): string | number {
  if (v == null) return "";
  if (typeof v === "number") return v;
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest) {
  try {
    const actor = await requireActor("attendance:manage");
    const { timeZone: tz } = await schoolLocale(actor.school_id);
    const t = await getT();
    const headers = HEADERS.map((h) => t(h));
    const sp = req.nextUrl.searchParams;
    const today = schoolDate(new Date(), tz);
    const svc = services(actor);
    const f = {
      from: sp.get("from") || addDays(today, -30),
      to: sp.get("to") || today,
      staffId: sp.get("staff") || undefined,
      status: sp.get("status") || undefined,
      gps: sp.get("gps") || undefined,
      approval: sp.get("approval") || undefined,
    };
    const [rows, staff] = await Promise.all([svc.attendance.list(actor, f), svc.repos.staff.list()]);
    const name = new Map(staff.map((s) => [s.staff_id, s.full_name]));
    const data = rows.map((r) => [
      r.attendance_id, r.staff_id, name.get(r.staff_id) ?? "", r.attendance_date,
      r.clock_in_timestamp ? schoolDateTime(r.clock_in_timestamp, tz) : "", r.clock_out_timestamp ? schoolDateTime(r.clock_out_timestamp, tz) : "",
      r.total_working_minutes ?? "", r.total_working_minutes != null ? Math.round((r.total_working_minutes / 60) * 100) / 100 : "",
      r.clock_in_status, r.clock_in_distance ?? "", r.clock_in_accuracy ?? "", r.clock_out_status, r.clock_out_distance ?? "",
      r.clock_out_accuracy ?? "", r.approval_status, r.source, r.notes,
    ].map(safe));
    log.info("attendance.export", { by: actor.user_id, rows: rows.length, format: sp.get("format") });
    const filename = `attendance_${f.from}_${f.to}`;

    if (sp.get("format") === "xlsx") {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(t("Chấm công"));
      ws.addRow(headers).font = { bold: true };
      data.forEach((d) => ws.addRow(d));
      ws.columns.forEach((c) => (c.width = 18));
      ws.views = [{ state: "frozen", ySplit: 1 }];
      const buf = await wb.xlsx.writeBuffer();
      return new NextResponse(buf as ArrayBuffer, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }
    // UTF-8 BOM so Excel shows Vietnamese characters correctly.
    const csv = "﻿" + [headers, ...data].map((r) => r.map(csvCell).join(",")).join("\r\n");
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}.csv"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof AuthorizationError) return NextResponse.json({ error: e.message }, { status: 403 });
    log.error("attendance.export_failed", errorInfo(e));
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
