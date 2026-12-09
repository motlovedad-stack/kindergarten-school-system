import { Pool } from "pg";
import type { ReadOpts, TableDriver } from "@/lib/repositories/driver";
import { NotFoundError } from "@/lib/repositories/driver";
import type { RawRow, TableSchema } from "@/lib/repositories/schema";
import { sqlTable } from "@/lib/repositories/supabase/sql";

/**
 * Test-only driver that talks to a local Postgres the way PostgREST does for a signed-in user:
 * each call is its own transaction running as role "authenticated" with the user's id in the JWT claims,
 * so the database rules (row level security + guard triggers) apply. With no `authUserId` it runs as the
 * table owner (like the service-role key).
 */
export class PgDriver implements TableDriver {
  constructor(private readonly pool: Pool, private readonly authUserId?: string) {}

  private async run<T>(fn: (q: (sql: string, params?: unknown[]) => Promise<{ rows: RawRow[]; rowCount: number | null }>) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("begin");
      if (this.authUserId) {
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: this.authUserId, role: "authenticated" })]);
        await c.query("set local role authenticated");
      }
      const out = await fn((sql, params) => c.query(sql, params as unknown[]) as never);
      await c.query("commit");
      return out;
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  private toDb(t: TableSchema, row: RawRow): RawRow {
    const out: RawRow = {};
    for (const [col, type] of Object.entries(t.columns)) {
      const v = row[col];
      out[col] = type === "nullable_number" && (v === "" || v == null) ? null : (v ?? (type === "string" ? "" : null));
    }
    if (row.school_id) out.school_id = String(row.school_id);
    return out;
  }

  async readAll(t: TableSchema, opts?: ReadOpts) {
    return this.run(async (q) => {
      const r = opts?.schoolId
        ? await q(`select * from public.${sqlTable(t)} where school_id = $1 order by ${t.idColumn}`, [opts.schoolId])
        : await q(`select * from public.${sqlTable(t)} order by ${t.idColumn}`);
      return r.rows;
    });
  }

  async append(t: TableSchema, rows: RawRow[]) {
    if (!rows.length) return;
    await this.run(async (q) => {
      for (const row of rows) {
        const r = this.toDb(t, row);
        const cols = Object.keys(r);
        await q(`insert into public.${sqlTable(t)} (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => r[c]));
      }
    });
  }

  async updateById(t: TableSchema, id: string, row: RawRow, opts?: { schoolId?: string }) {
    const r = this.toDb(t, row);
    const cols = Object.keys(r);
    const params: unknown[] = cols.map((c) => r[c]);
    params.push(id);
    let where = `${t.idColumn} = $${params.length}`;
    if (opts?.schoolId) {
      params.push(opts.schoolId);
      where += ` and school_id = $${params.length}`;
    }
    const res = await this.run((q) => q(`update public.${sqlTable(t)} set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} where ${where}`, params));
    if (!res.rowCount) throw new NotFoundError(`${t.name} ${id}`);
  }
}
