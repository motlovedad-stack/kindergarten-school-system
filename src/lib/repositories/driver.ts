import type { RawRow, TableSchema } from "./schema";

/**
 * Low-level storage driver. Implemented by Google Sheets (production) and memory (tests/dev).
 * A PostgreSQL migration can either implement this driver or replace the repositories directly.
 */
export interface TableDriver {
  /**
   * Read every row. `fresh` bypasses any short-lived cache (used before conflict-sensitive writes).
   * `schoolId` lets a driver that can filter in storage (Supabase) return only that school's rows.
   * Drivers may ignore it: ScopedDriver filters again in memory, so ignoring it is never unsafe.
   */
  readAll(table: TableSchema, opts?: ReadOpts): Promise<RawRow[]>;
  append(table: TableSchema, rows: RawRow[]): Promise<void>;
  /**
   * Replace the row whose id column equals `id`. Throws NotFoundError if missing.
   * With `schoolId`, a row belonging to another school counts as missing.
   */
  updateById(table: TableSchema, id: string, row: RawRow, opts?: { schoolId?: string }): Promise<void>;
}

export interface ReadOpts {
  fresh?: boolean;
  schoolId?: string;
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`Không tìm thấy ${what}`);
    this.name = "NotFoundError";
  }
}

export class StorageUnavailableError extends Error {
  constructor(message = "Hệ thống dữ liệu tạm thời không truy cập được. Vui lòng thử lại.") {
    super(message);
    this.name = "StorageUnavailableError";
  }
}
