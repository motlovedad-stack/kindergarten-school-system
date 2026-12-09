"use server";

import { refresh } from "next/cache";
import { requireActor, runAction, services } from "@/lib/session";
import { clockSchema, parse } from "@/lib/validation/schemas";
import type { ApprovalStatus } from "@/lib/domain/types";

export interface ClockActionData {
  kind: "in" | "out";
  timestamp: string;
  gpsStatus: string;
  distance: number | null;
  reasons: string[];
  minutes: number | null;
  approval: ApprovalStatus;
  alreadyRecorded: boolean;
}

export async function clockAction(kind: "in" | "out", payload: unknown) {
  return runAction<ClockActionData>(`clock_${kind}`, async () => {
    const actor = await requireActor("attendance:self");
    const input = parse(clockSchema, payload);
    const svc = services(actor).attendance;
    const res = kind === "in" ? await svc.clockIn(actor, input) : await svc.clockOut(actor, input);
    refresh();
    return {
      kind,
      timestamp: kind === "in" ? res.record.clock_in_timestamp : res.record.clock_out_timestamp,
      gpsStatus: res.verdict.status,
      distance: res.verdict.distance,
      reasons: res.verdict.reasons,
      minutes: res.record.total_working_minutes,
      approval: res.record.approval_status,
      alreadyRecorded: !!res.alreadyRecorded,
    };
  });
}

function str(form: FormData, k: string) {
  return String(form.get(k) ?? "").trim();
}

export async function correctAttendanceAction(id: string, _prev: unknown, form: FormData) {
  return runAction("correct_attendance", async () => {
    const actor = await requireActor("attendance:manage");
    await services(actor).attendance.correct(actor, id, {
      date: str(form, "date"),
      clockIn: str(form, "clock_in"),
      clockOut: str(form, "clock_out"),
      approval: (str(form, "approval") || "pending") as ApprovalStatus,
      notes: str(form, "notes").slice(0, 500),
      reason: str(form, "reason").slice(0, 500),
    });
    refresh();
  }, "Đã lưu và ghi nhật ký chỉnh sửa.");
}

export async function reviewAttendanceAction(id: string, decision: "approve" | "reject", _prev: unknown, form: FormData) {
  return runAction("review_attendance", async () => {
    const actor = await requireActor("attendance:manage");
    await services(actor).attendance.review(actor, id, decision, str(form, "reason").slice(0, 500));
    refresh();
  }, decision === "approve" ? "Đã duyệt chấm công." : "Đã từ chối chấm công.");
}

export async function createManualAttendanceAction(_prev: unknown, form: FormData) {
  return runAction("manual_attendance", async () => {
    const actor = await requireActor("attendance:manage");
    const r = await services(actor).attendance.createManual(actor, {
      staffId: str(form, "staff_id"),
      date: str(form, "date"),
      clockIn: str(form, "clock_in"),
      clockOut: str(form, "clock_out"),
      notes: str(form, "notes").slice(0, 500),
      reason: str(form, "reason").slice(0, 500),
      approve: form.get("approve") === "on",
    });
    return r.attendance_id;
  }, "Đã thêm chấm công.");
}
