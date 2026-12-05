import { sheets as sheetsApi, type sheets_v4 } from "@googleapis/sheets";
import { JWT } from "google-auth-library";
import type { TableDriver } from "../driver";
import { NotFoundError, StorageUnavailableError } from "../driver";
import type { Cell, RawRow, TableSchema } from "../schema";
import { log, errorInfo } from "../../logger";

export interface SheetsConfig {
  spreadsheetId: string;
  clientEmail: string;
  privateKey: string;
  cacheTtlMs?: number;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND", "ECONNREFUSED"]);

function statusOf(err: unknown): number | undefined {
  const e = err as { code?: unknown; status?: unknown; response?: { status?: number } };
  if (typeof e?.response?.status === "number") return e.response.status;
  if (typeof e?.status === "number") return e.status;
  if (typeof e?.code === "number") return e.code;
  return undefined;
}

function isRetryable(err: unknown): boolean {
  const status = statusOf(err);
  if (status && RETRYABLE_STATUS.has(status)) return true;
  const code = (err as { code?: unknown })?.code;
  return typeof code === "string" && RETRYABLE_CODES.has(code);
}

export async function withRetry<T>(op: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err) || i === attempts - 1) break;
      const delay = Math.min(8000, 400 * 2 ** i) + Math.floor(Math.random() * 250);
      log.warn("sheets.retry", { op, attempt: i + 1, status: statusOf(err), delay });
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  log.error("sheets.failed", { op, status: statusOf(lastErr), ...errorInfo(lastErr) });
  if (isRetryable(lastErr)) throw new StorageUnavailableError();
  throw lastErr;
}

/** Column index (0-based) -> A1 letters. */
export function colLetter(index: number): string {
  let s = "";
  let n = index + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

/** Simple promise-chain mutex per key (serialises writes inside one server instance). */
class KeyedMutex {
  private chains = new Map<string, Promise<unknown>>();
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.chains.set(key, next.catch(() => undefined));
    return next;
  }
}

export class SheetsDriver implements TableDriver {
  private api: sheets_v4.Sheets;
  private cache = new Map<string, { at: number; headers: string[]; rows: RawRow[] }>();
  private mutex = new KeyedMutex();
  private ttl: number;

  constructor(private readonly cfg: SheetsConfig, api?: sheets_v4.Sheets) {
    this.ttl = cfg.cacheTtlMs ?? 4000;
    if (api) {
      this.api = api; // injected in tests
      return;
    }
    const auth = new JWT({
      email: cfg.clientEmail,
      key: cfg.privateKey,
      // Least privilege: Sheets only, no Drive scope. The sheet must be shared with this account.
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    this.api = sheetsApi({ version: "v4", auth });
  }

  private async load(t: TableSchema, fresh: boolean) {
    const cached = this.cache.get(t.name);
    if (!fresh && cached && Date.now() - cached.at < this.ttl) return cached;
    const res = await withRetry(`read:${t.name}`, () =>
      this.api.spreadsheets.values.get({
        spreadsheetId: this.cfg.spreadsheetId,
        range: `${q(t.name)}!A1:ZZ`,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "FORMATTED_STRING",
      }),
    );
    const values = (res.data.values ?? []) as Cell[][];
    const headers = (values[0] ?? []).map((h) => String(h ?? "").trim());
    const missing = Object.keys(t.columns).filter((c) => !headers.includes(c));
    if (missing.length) {
      throw new Error(
        `Sheet "${t.name}" is missing columns: ${missing.join(", ")}. Run "npm run sheets:init".`,
      );
    }
    const rows: RawRow[] = [];
    for (let i = 1; i < values.length; i++) {
      const line = values[i];
      if (!line || line.every((c) => c === "" || c == null)) continue;
      const row: RawRow = {};
      headers.forEach((h, idx) => {
        if (h) row[h] = line[idx] ?? "";
      });
      rows.push(row);
    }
    const entry = { at: Date.now(), headers, rows };
    this.cache.set(t.name, entry);
    return entry;
  }

  async readAll(t: TableSchema, opts?: { fresh?: boolean }) {
    return (await this.load(t, !!opts?.fresh)).rows.map((r) => ({ ...r }));
  }

  private toLine(headers: string[], row: RawRow): Cell[] {
    return headers.map((h) => (h in row ? row[h] : ""));
  }

  async append(t: TableSchema, rows: RawRow[]) {
    await this.mutex.run(t.name, async () => {
      const { headers } = await this.load(t, false);
      await withRetry(`append:${t.name}`, () =>
        this.api.spreadsheets.values.append({
          spreadsheetId: this.cfg.spreadsheetId,
          range: `${q(t.name)}!A1`,
          // RAW: values are stored literally. Prevents formula injection (e.g. "=IMPORTXML(...)").
          valueInputOption: "RAW",
          insertDataOption: "INSERT_ROWS",
          requestBody: { values: rows.map((r) => this.toLine(headers, r)) },
        }),
      );
      this.cache.delete(t.name);
    });
  }

  async updateById(t: TableSchema, id: string, row: RawRow) {
    if (t.appendOnly) throw new Error(`${t.name} is append-only`);
    await this.mutex.run(t.name, async () => {
      const { headers } = await this.load(t, true);
      const idCol = headers.indexOf(t.idColumn);
      const colRange = `${q(t.name)}!${colLetter(idCol)}:${colLetter(idCol)}`;
      const res = await withRetry(`locate:${t.name}`, () =>
        this.api.spreadsheets.values.get({ spreadsheetId: this.cfg.spreadsheetId, range: colRange }),
      );
      const ids = (res.data.values ?? []).map((r) => String(r?.[0] ?? ""));
      const matches = ids.map((v, i) => (v === id ? i : -1)).filter((i) => i > 0);
      if (matches.length === 0) throw new NotFoundError(`${t.name} ${id}`);
      if (matches.length > 1) throw new Error(`${t.name}: duplicate id ${id} found; fix the sheet manually`);
      const rowNumber = matches[0] + 1; // 1-based sheet row
      await withRetry(`update:${t.name}`, () =>
        this.api.spreadsheets.values.update({
          spreadsheetId: this.cfg.spreadsheetId,
          range: `${q(t.name)}!A${rowNumber}:${colLetter(headers.length - 1)}${rowNumber}`,
          valueInputOption: "RAW",
          requestBody: { values: [this.toLine(headers, row)] },
        }),
      );
      this.cache.delete(t.name);
    });
  }

  /** Creates missing tabs and adds any missing header columns. Never deletes or reorders data. */
  async initialize(tables: TableSchema[]): Promise<string[]> {
    const report: string[] = [];
    const meta = await withRetry("meta", () =>
      this.api.spreadsheets.get({ spreadsheetId: this.cfg.spreadsheetId, fields: "sheets.properties" }),
    );
    const existing = new Set((meta.data.sheets ?? []).map((s) => s.properties?.title ?? ""));
    const toCreate = tables.filter((t) => !existing.has(t.name));
    if (toCreate.length) {
      await withRetry("create-tabs", () =>
        this.api.spreadsheets.batchUpdate({
          spreadsheetId: this.cfg.spreadsheetId,
          requestBody: {
            requests: toCreate.map((t) => ({
              addSheet: { properties: { title: t.name, gridProperties: { frozenRowCount: 1 } } },
            })),
          },
        }),
      );
      report.push(...toCreate.map((t) => `created tab ${t.name}`));
    }
    for (const t of tables) {
      const res = await withRetry(`headers:${t.name}`, () =>
        this.api.spreadsheets.values.get({ spreadsheetId: this.cfg.spreadsheetId, range: `${q(t.name)}!1:1` }),
      );
      const headers = ((res.data.values ?? [])[0] ?? []).map((h) => String(h).trim());
      const missing = Object.keys(t.columns).filter((c) => !headers.includes(c));
      if (missing.length) {
        const next = [...headers, ...missing];
        await withRetry(`write-headers:${t.name}`, () =>
          this.api.spreadsheets.values.update({
            spreadsheetId: this.cfg.spreadsheetId,
            range: `${q(t.name)}!A1:${colLetter(next.length - 1)}1`,
            valueInputOption: "RAW",
            requestBody: { values: [next] },
          }),
        );
        report.push(`${t.name}: added columns ${missing.join(", ")}`);
      }
      this.cache.delete(t.name);
    }
    return report;
  }
}
