import type { TableSchema } from "../schema";

/** Postgres table name for a schema: the Sheet tab name in lower case (e.g. Attendance_Audit_Log -> attendance_audit_log). */
export const sqlTable = (t: TableSchema) => t.name.toLowerCase();

const SQL_TYPE = {
  string: "text not null default ''",
  number: "double precision not null default 0",
  nullable_number: "double precision",
  boolean: "boolean not null default false",
} as const;

/** CREATE TABLE statement matching the Sheet columns exactly (same names, same order). */
export function createTableSql(t: TableSchema): string {
  const cols = Object.entries(t.columns).map(([c, type]) =>
    c === t.idColumn ? `  ${c} text primary key` : `  ${c} ${SQL_TYPE[type]}`,
  );
  return `create table if not exists public.${sqlTable(t)} (\n${cols.join(",\n")}\n);\n` +
    // Only the server (service role) reads/writes these tables. RLS on with no policies blocks the anon key.
    `alter table public.${sqlTable(t)} enable row level security;\n`;
}
