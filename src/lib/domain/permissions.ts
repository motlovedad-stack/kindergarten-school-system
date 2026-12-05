import type { Role } from "./types";

export type Permission =
  | "attendance:self"
  | "attendance:manage"
  | "staff:manage"
  | "staff:manage_principal"
  | "students:manage"
  | "payroll:view"
  | "settings:manage"
  | "audit:view";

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
  ],
  admin: [
    "attendance:self",
    "attendance:manage",
    "staff:manage",
    "students:manage",
    "payroll:view",
    "settings:manage",
    "audit:view",
  ],
  teacher: ["attendance:self"],
};

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role]?.includes(permission) ?? false;
}

export function isAdminRole(role: Role): boolean {
  return role === "principal" || role === "admin";
}

export const ROLE_LABEL: Record<Role, string> = {
  principal: "Principal",
  admin: "Administrator",
  teacher: "Teacher",
};
