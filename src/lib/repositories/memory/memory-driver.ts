import fs from "node:fs";
import path from "node:path";
import type { TableDriver } from "../driver";
import { NotFoundError } from "../driver";
import type { RawRow, TableSchema } from "../schema";

/**
 * In-memory driver for tests and local demo. Optionally persists to a JSON file
 * so data survives dev-server restarts. Never used in production.
 */
export class MemoryDriver implements TableDriver {
  private tables = new Map<string, RawRow[]>();

  constructor(private readonly filePath?: string) {
    if (filePath && fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, RawRow[]>;
      for (const [k, v] of Object.entries(data)) this.tables.set(k, v);
    }
  }

  private rows(t: TableSchema) {
    if (!this.tables.has(t.name)) this.tables.set(t.name, []);
    return this.tables.get(t.name)!;
  }

  private persist() {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.tables), null, 1));
    fs.renameSync(tmp, this.filePath);
  }

  async readAll(t: TableSchema) {
    return this.rows(t).map((r) => ({ ...r }));
  }

  async append(t: TableSchema, rows: RawRow[]) {
    this.rows(t).push(...rows.map((r) => ({ ...r })));
    this.persist();
  }

  async updateById(t: TableSchema, id: string, row: RawRow) {
    if (t.appendOnly) throw new Error(`${t.name} is append-only`);
    const rows = this.rows(t);
    const i = rows.findIndex((r) => String(r[t.idColumn]) === id);
    if (i < 0) throw new NotFoundError(`${t.name} ${id}`);
    rows[i] = { ...row };
    this.persist();
  }

  isEmpty() {
    return [...this.tables.values()].every((r) => r.length === 0);
  }
}
