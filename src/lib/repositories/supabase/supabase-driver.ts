import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ReadOpts, TableDriver } from "../driver";
import { NotFoundError, StorageUnavailableError } from "../driver";
import type { RawRow, TableSchema } from "../schema";
import { sqlTable } from "./sql";
import { log } from "../../logger";

export interface SupabaseDataConfig {
  url?: string;
  serviceRoleKey?: string;
  /** Short per-instance read cache. Writes from this instance clear it immediately. */
  cacheTtlMs?: number;
}

const PAGE = 1000; // PostgREST returns at most 1000 rows per request by default.

/** Stores each Sheet tab as a Postgres table with the same columns. Server only (service role). */
export class SupabaseDriver implements TableDriver {
  private client: SupabaseClient | (() => Promise<SupabaseClient>);
  private cache = new Map<string, { at: number; rows: Promise<RawRow[]> }>();
  private ttl: number;

  /**
   * `client` may be a ready client or a function returning one (used for the signed-in person's own
   * request-scoped client, so the database rules apply). Without one, the service-role client is used.
   */
  constructor(cfg: SupabaseDataConfig, client?: SupabaseClient | (() => Promise<SupabaseClient>)) {
    this.ttl = cfg.cacheTtlMs ?? 2000;
    if (!client && (!cfg.url || !cfg.serviceRoleKey)) throw new Error("SupabaseDriver needs a client or url + serviceRoleKey");
    this.client = client ?? createClient(cfg.url!, cfg.serviceRoleKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
  }

  private async db(): Promise<SupabaseClient> {
    return typeof this.client === "function" ? this.client() : this.client;
  }

  private fail(op: string, t: TableSchema, error: { message: string; code?: string }): never {
    log.error("supabase.failed", { op, table: sqlTable(t), code: error.code, message: error.message });
    throw new StorageUnavailableError();
  }

  private async fetchAll(t: TableSchema, schoolId?: string): Promise<RawRow[]> {
    const out: RawRow[] = [];
    for (let from = 0; ; from += PAGE) {
      let query = (await this.db()).from(sqlTable(t)).select("*");
      if (schoolId) query = query.eq("school_id", schoolId);
      const { data, error } = await query
        .order(t.idColumn, { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) this.fail("read", t, error);
      out.push(...((data ?? []) as RawRow[]));
      if (!data || data.length < PAGE) break;
    }
    return out;
  }

  /** Cache entries are per table AND per school, so one school's rows are never served to another. */
  private cacheKey(t: TableSchema, schoolId?: string) {
    return `${t.name}|${schoolId ?? "*"}`;
  }

  /** A write to a table drops every cached read of that table, for all schools. */
  private invalidate(t: TableSchema) {
    for (const k of this.cache.keys()) if (k.startsWith(`${t.name}|`)) this.cache.delete(k);
  }

  async readAll(t: TableSchema, opts?: ReadOpts) {
    const key = this.cacheKey(t, opts?.schoolId);
    const hit = this.cache.get(key);
    let rows: Promise<RawRow[]>;
    if (!opts?.fresh && hit && Date.now() - hit.at < this.ttl) rows = hit.rows;
    else {
      rows = this.fetchAll(t, opts?.schoolId);
      this.cache.set(key, { at: Date.now(), rows });
      rows.catch(() => this.cache.delete(key));
    }
    return (await rows).map((r) => ({ ...r }));
  }

  /**
   * Sheet code writes "" for empty numbers; Postgres wants null.
   * school_id is not part of the shared table schemas; it is sent only when the row carries one
   * (ScopedDriver stamps it). Otherwise the column is left out and the database default applies.
   */
  private toDb(t: TableSchema, row: RawRow): RawRow {
    const out: RawRow = {};
    for (const [col, type] of Object.entries(t.columns)) {
      const v = row[col];
      out[col] = type === "nullable_number" && (v === "" || v == null) ? null : (v ?? (type === "string" ? "" : null));
    }
    if (row.school_id != null && row.school_id !== "") out.school_id = String(row.school_id);
    return out;
  }

  async append(t: TableSchema, rows: RawRow[]) {
    if (!rows.length) return;
    const { error } = await (await this.db()).from(sqlTable(t)).insert(rows.map((r) => this.toDb(t, r)));
    this.invalidate(t);
    if (error) this.fail("append", t, error);
  }

  async updateById(t: TableSchema, id: string, row: RawRow, opts?: { schoolId?: string }) {
    if (t.appendOnly) throw new Error(`${t.name} is append-only`);
    let query = (await this.db()).from(sqlTable(t)).update(this.toDb(t, row)).eq(t.idColumn, id);
    if (opts?.schoolId) query = query.eq("school_id", opts.schoolId);
    const { data, error } = await query.select(t.idColumn);
    this.invalidate(t);
    if (error) this.fail("update", t, error);
    if (!data || data.length === 0) throw new NotFoundError(`${t.name} ${id}`);
  }

  /** Bulk upsert by id. Used only by the one-time import. */
  async upsert(t: TableSchema, rows: RawRow[]) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await (await this.db())
        .from(sqlTable(t))
        .upsert(rows.slice(i, i + 500).map((r) => this.toDb(t, r)), { onConflict: t.idColumn });
      if (error) this.fail("upsert", t, error);
    }
    this.invalidate(t);
  }
}
