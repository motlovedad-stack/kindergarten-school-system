import type { RawRow, TableSchema } from "./schema";

/**
 * Low-level storage driver. Implemented by Google Sheets (production) and memory (tests/dev).
 * A PostgreSQL migration can either implement this driver or replace the repositories directly.
 */
export interface TableDriver {
  /** Read every row. `fresh` bypasses any short-lived cache (used before conflict-sensitive writes). */
  readAll(table: TableSchema, opts?: { fresh?: boolean }): Promise<RawRow[]>;
  append(table: TableSchema, rows: RawRow[]): Promise<void>;
  /** Replace the row whose id column equals `id`. Throws NotFoundError if missing. */
  updateById(table: TableSchema, id: string, row: RawRow): Promise<void>;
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
