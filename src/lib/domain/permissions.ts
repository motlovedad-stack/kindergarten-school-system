import type { Role } from "./types";

export type Permission =
  | "attendance:self"
  | "attendance:manage"
  | "staff:manage"
  | "staff:manage_principal"
  | "students:manage"
  | "payroll:view"
  | "settings:manage"
  | "audit:view"
  | "student_attendance:take"
  | "billing:manage"
  /** Courses, class groups, timetable and enrollments (docs/COURSES.md). */
  | "courses:manage"
  /** See one's own lessons and mark them held. */
  | "lessons:teach";

const MATRIX: Record<Role, readonly Permission[]> = {
  principal: [
    "attendance:self",
    "attendance:manage",
    "staff:manage",
    "staff:manage_principal",
    "students:manage",
    "payroll:view",
    "settings:manage",
    "audit:view",
    "student_attendance:take",
    "billing:manage",
    "courses:manage",
    "lessons:teach",
  ],
  admin: [
    "attendance:self",
    "attendance:manage",
    "staff:manage",
    "students:manage",
    "payroll:view",
    "settings:manage",
    "audit:view",
    "student_attendance:take",
    "billing:manage",
    "courses:manage",
    "lessons:teach",
  ],
  teacher: ["attendance:self", "student_attendance:take", "lessons:teach"],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}

export function isAdminRole(role: Role): boolean {
  return role === "principal" || role === "admin";
}

export const ROLE_LABEL: Record<Role, string> = {
  principal: "Hiệu trưởng",
  admin: "Quản trị viên",
  teacher: "Giáo viên",
};
