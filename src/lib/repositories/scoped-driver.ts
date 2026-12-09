import type { ReadOpts, TableDriver } from "./driver";
import { NotFoundError } from "./driver";
import type { RawRow, TableSchema } from "./schema";

/** The school every row belonged to before multi-school support (see the schools migration). */
export const DEFAULT_SCHOOL_ID = "SCH-1";

/** The school a stored row belongs to. Rows written before multi-school support have none: School #1. */
export function rowSchool(row: RawRow): string {
  const v = row.school_id;
  return v == null || v === "" ? DEFAULT_SCHOOL_ID : String(v);
}

/**
 * Wraps a driver so that everything read or written belongs to one school.
 * This is the single place where school separation happens for app data:
 *  - reads return only this school's rows (filtered in storage when the driver supports it,
 *    and always filtered again here, so a driver that ignores the filter still cannot leak);
 *  - new rows are stamped with this school;
 *  - updates are refused for rows of another school, and can never move a row to another school.
 */
export class ScopedDriver implements TableDriver {
  constructor(
    private readonly inner: TableDriver,
    readonly schoolId: string,
  ) {
    if (!schoolId) throw new Error("ScopedDriver needs a school id");
  }

  async readAll(t: TableSchema, opts?: ReadOpts): Promise<RawRow[]> {
    const rows = await this.inner.readAll(t, { ...opts, schoolId: this.schoolId });
    return rows.filter((r) => rowSchool(r) === this.schoolId);
  }

  async append(t: TableSchema, rows: RawRow[]): Promise<void> {
    await this.inner.append(t, rows.map((r) => ({ ...r, school_id: this.schoolId })));
  }

  async updateById(t: TableSchema, id: string, row: RawRow): Promise<void> {
    const current = (await this.inner.readAll(t, { fresh: true, schoolId: this.schoolId })).find(
      (r) => String(r[t.idColumn]) === id,
    );
    if (!current || rowSchool(current) !== this.schoolId) throw new NotFoundError(`${t.name} ${id}`);
    await this.inner.updateById(t, id, { ...row, school_id: this.schoolId }, { schoolId: this.schoolId });
  }
}
