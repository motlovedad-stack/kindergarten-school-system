import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TableDriver } from "../driver";
import { NotFoundError, StorageUnavailableError } from "../driver";
import type { RawRow, TableSchema } from "../schema";
import { sqlTable } from "./sql";
import { log } from "../../logger";

export interface SupabaseDataConfig {
  url: string;
  serviceRoleKey: string;
  /** Short per-instance read cache. Writes from this instance clear it immediately. */
  cacheTtlMs?: number;
}

const PAGE = 1000; // PostgREST returns at most 1000 rows per request by default.

/** Stores each Sheet tab as a Postgres table with the same columns. Server only (service role). */
export class SupabaseDriver implements TableDriver {
  private db: SupabaseClient;
  private cache = new Map<string, { at: number; rows: Promise<RawRow[]> }>();
  private ttl: number;

  constructor(cfg: SupabaseDataConfig, client?: SupabaseClient) {
    this.ttl = cfg.cacheTtlMs ?? 2000;
    this.db = client ?? createClient(cfg.url, cfg.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
  }

  private fail(op: string, t: TableSchema, error: { message: string; code?: string }): never {
    log.error("supabase.failed", { op, table: sqlTable(t), code: error.code, message: error.message });
    throw new StorageUnavailableError();
  }

  private async fetchAll(t: TableSchema): Promise<RawRow[]> {
    const out: RawRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db
        .from(sqlTable(t))
        .select("*")
        .order(t.idColumn, { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) this.fail("read", t, error);
      out.push(...((data ?? []) as RawRow[]));
      if (!data || data.length < PAGE) break;
    }
    return out;
  }

  async readAll(t: TableSchema, opts?: { fresh?: boolean }) {
    const hit = this.cache.get(t.name);
    let rows: Promise<RawRow[]>;
    if (!opts?.fresh && hit && Date.now() - hit.at < this.ttl) rows = hit.rows;
    else {
      rows = this.fetchAll(t);
      this.cache.set(t.name, { at: Date.now(), rows });
      rows.catch(() => this.cache.delete(t.name));
    }
    return (await rows).map((r) => ({ ...r }));
  }

  /** Sheet code writes "" for empty numbers; Postgres wants null. */
  private toDb(t: TableSchema, row: RawRow): RawRow {
    const out: RawRow = {};
    for (const [col, type] of Object.entries(t.columns)) {
      const v = row[col];
      out[col] = type === "nullable_number" && (v === "" || v == null) ? null : (v ?? (type === "string" ? "" : null));
    }
    return out;
  }

  async append(t: TableSchema, rows: RawRow[]) {
    if (!rows.length) return;
    const { error } = await this.db.from(sqlTable(t)).insert(rows.map((r) => this.toDb(t, r)));
    this.cache.delete(t.name);
    if (error) this.fail("append", t, error);
  }

  async updateById(t: TableSchema, id: string, row: RawRow) {
    if (t.appendOnly) throw new Error(`${t.name} is append-only`);
    const { data, error } = await this.db
      .from(sqlTable(t))
      .update(this.toDb(t, row))
      .eq(t.idColumn, id)
      .select(t.idColumn);
    this.cache.delete(t.name);
    if (error) this.fail("update", t, error);
    if (!data || data.length === 0) throw new NotFoundError(`${t.name} ${id}`);
  }

  /** Bulk upsert by id. Used only by the one-time import. */
  async upsert(t: TableSchema, rows: RawRow[]) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await this.db
        .from(sqlTable(t))
        .upsert(rows.slice(i, i + 500).map((r) => this.toDb(t, r)), { onConflict: t.idColumn });
      if (error) this.fail("upsert", t, error);
    }
    this.cache.delete(t.name);
  }
}
