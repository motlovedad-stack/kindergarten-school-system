import type { Repositories } from "../repositories/types";
import type { AdminAudit, AttendanceAction } from "../domain/types";
import { newId, ID_PREFIX } from "../domain/ids";

export async function auditAttendance(
  repos: Repositories,
  e: { attendance_id: string; action: AttendanceAction; old: unknown; new: unknown; by: string; reason?: string; at?: Date },
) {
  await repos.attendanceAudit.append({
    audit_id: newId(ID_PREFIX.audit),
    attendance_id: e.attendance_id,
    action: e.action,
    old_value: e.old == null ? "" : JSON.stringify(e.old),
    new_value: e.new == null ? "" : JSON.stringify(e.new),
    changed_by: e.by,
    reason: e.reason ?? "",
    timestamp: (e.at ?? new Date()).toISOString(),
  });
}

export async function auditAdmin(
  repos: Repositories,
  e: { entity_type: AdminAudit["entity_type"]; entity_id: string; action: string; old: unknown; new: unknown; by: string; reason?: string },
) {
  await repos.adminAudit.append({
    audit_id: newId(ID_PREFIX.adminAudit),
    entity_type: e.entity_type,
    entity_id: e.entity_id,
    action: e.action,
    old_value: e.old == null ? "" : JSON.stringify(e.old),
    new_value: e.new == null ? "" : JSON.stringify(e.new),
    changed_by: e.by,
    reason: e.reason ?? "",
    timestamp: new Date().toISOString(),
  });
}
