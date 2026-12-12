import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TABLES } from "@/lib/repositories/schema";
import {
  CLASS_KINDS,
  COURSE_COLUMNS_ON_EXISTING_TABLES,
  COURSE_STATUSES,
  COURSE_TABLES,
  ENROLLMENT_STATUSES,
  FEE_PLANS,
  PAY_TYPES,
  SESSION_STATUSES,
} from "@/lib/repositories/course-schema";

const ROOT = path.resolve(import.meta.dirname, "..");
const migration = readFileSync(path.join(ROOT, "supabase/migrations/20261212000000_courses.sql"), "utf8");
const undo = readFileSync(path.join(ROOT, "supabase/rollback/20261212000000_courses_down.sql"), "utf8");

const DB_TABLE: Record<keyof typeof COURSE_TABLES, string> = {
  courses: "courses",
  classSchedules: "class_schedules",
  classSessions: "class_sessions",
  enrollments: "enrollments",
  invoiceLines: "invoice_lines",
};
const DB_EXISTING: Record<keyof typeof COURSE_COLUMNS_ON_EXISTING_TABLES, string> = {
  classes: "classes",
  studentAttendance: "student_attendance",
  staff: "staff",
  payroll: "payroll_summary",
};

/** The column names in a "create table public.X (...)" block of the migration. */
function createdColumns(table: string): string[] {
  const m = migration.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  if (!m) throw new Error(`no create table for ${table}`);
  return m[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[a-z_]+ (text|double precision|smallint)/.test(line))
    .map((line) => line.split(" ")[0])
    .filter((col) => col !== "school_id");
}

function checkValues(constraint: RegExp): string[] {
  const m = migration.match(constraint);
  if (!m) throw new Error(`no check matching ${constraint}`);
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
}

describe("courses database change", () => {
  it("creates exactly the columns the app's table list describes", () => {
    for (const [key, schema] of Object.entries(COURSE_TABLES)) {
      const table = DB_TABLE[key as keyof typeof COURSE_TABLES];
      expect(createdColumns(table).sort(), table).toEqual(Object.keys(schema.columns).sort());
      expect(createdColumns(table), table).toContain(schema.idColumn);
    }
  });

  it("adds every new column on the existing tables, and the undo removes it", () => {
    for (const [key, columns] of Object.entries(COURSE_COLUMNS_ON_EXISTING_TABLES)) {
      const table = DB_EXISTING[key as keyof typeof COURSE_COLUMNS_ON_EXISTING_TABLES];
      for (const col of Object.keys(columns)) {
        expect(migration, `${table}.${col}`).toMatch(new RegExp(`alter table public\\.${table} add column if not exists ${col} `));
        expect(undo, `${table}.${col}`).toMatch(new RegExp(`drop column if exists ${col}\\b`));
      }
    }
  });

  it("allows the same values in the database as the app", () => {
    expect(checkValues(/classes_kind_check check \(kind in \(([^)]*)\)/)).toEqual([...CLASS_KINDS]);
    expect(checkValues(/fee_plan text [^\n]*check \(fee_plan in \(([^)]*)\)/)).toEqual([...FEE_PLANS]);
    expect(checkValues(/status text not null default 'active' check \(status in \(('active', 'archived')\)/)).toEqual([...COURSE_STATUSES]);
    expect(checkValues(/status text not null default 'scheduled' check \(status in \(([^)]*)\)/)).toEqual([...SESSION_STATUSES]);
    expect(checkValues(/status text not null default 'active' check \(status in \(('active', 'paused'[^)]*)\)/)).toEqual([...ENROLLMENT_STATUSES]);
    expect(checkValues(/staff_pay_type_check check \(pay_type in \(([^)]*)\)/)).toEqual([...PAY_TYPES]);
  });

  it("puts the new tables and columns in TABLES, so every storage backend reads and writes them", () => {
    for (const [key, columns] of Object.entries(COURSE_COLUMNS_ON_EXISTING_TABLES)) {
      const existing = TABLES[key as keyof typeof COURSE_COLUMNS_ON_EXISTING_TABLES].columns as Record<string, string>;
      for (const [col, type] of Object.entries(columns)) expect(existing[col], `${key}.${col}`).toBe(type);
    }
    for (const [key, schema] of Object.entries(COURSE_TABLES)) expect(TABLES[key as keyof typeof COURSE_TABLES], key).toEqual(schema);
  });

  it("writes the database's own default where it only allows certain values", () => {
    // Rows saved without these (older code, or Google Sheets rows from before) must not break the database checks.
    expect(TABLES.classes.defaults.kind).toBe("homeroom");
    expect(TABLES.staff.defaults.pay_type).toBe("hourly");
    expect(migration).toMatch(/classes add column if not exists kind text not null default 'homeroom'/);
    expect(migration).toMatch(/staff add column if not exists pay_type text not null default 'hourly'/);
    expect(COURSE_TABLES.courses.defaults).toEqual({ fee_plan: "monthly", status: "active" });
    expect(COURSE_TABLES.classSessions.defaults).toEqual({ status: "scheduled" });
    expect(COURSE_TABLES.enrollments.defaults).toEqual({ status: "active" });
  });

  it("drops every new table in the undo", () => {
    for (const table of Object.values(DB_TABLE)) expect(undo).toContain(`drop table if exists public.${table};`);
  });
});
