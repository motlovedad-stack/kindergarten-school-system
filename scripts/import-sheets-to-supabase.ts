/**
 * One-time copy of every Google Sheet tab into Supabase. The Sheet is only read, never changed.
 * Safe to re-run: rows are upserted by id. Afterwards it re-reads both sides and compares
 * row counts and money/minute totals per table.
 *
 *   npm run import:sheets                 # reads the Sheet with the GOOGLE_* service account
 *   npm run import:sheets -- --from dump.json   # or from a JSON dump { "Users": [ {...}, ... ], ... }
 *   add --dry-run to only check the data
 */
import fs from "node:fs";
import { TABLES, decodeRow, encodeRow, type RawRow, type TableSchema } from "../src/lib/repositories/schema";
import { SheetsDriver } from "../src/lib/repositories/sheets/sheets-driver";
import { SupabaseDriver } from "../src/lib/repositories/supabase/supabase-driver";
import { sheetsConfig, supabaseConfig } from "../src/lib/config";

const args = process.argv.slice(2);
const fromFile = args.includes("--from") ? args[args.indexOf("--from") + 1] : undefined;
const dryRun = args.includes("--dry-run");

/** Normalise any stored row to exactly what the app would write (types, empty values). */
const normalise = (t: TableSchema, r: RawRow) => encodeRow(t, decodeRow<Record<string, unknown>>(t, r));

function totals(t: TableSchema, rows: RawRow[]) {
  const out: Record<string, number> = { rows: rows.length };
  for (const [c, type] of Object.entries(t.columns))
    if (type === "number" || type === "nullable_number")
      out[c] = Math.round(rows.reduce((s, r) => s + (Number(r[c]) || 0), 0) * 100) / 100;
  return out;
}

async function main() {
  const source: Record<string, RawRow[]> = {};
  if (fromFile) Object.assign(source, JSON.parse(fs.readFileSync(fromFile, "utf8")));
  else {
    const sheets = new SheetsDriver(sheetsConfig());
    for (const t of Object.values(TABLES)) source[t.name] = await sheets.readAll(t, { fresh: true });
  }
  const db = new SupabaseDriver({ ...supabaseConfig(), cacheTtlMs: 0 });

  let ok = true;
  for (const t of Object.values(TABLES)) {
    const rows = (source[t.name] ?? []).map((r) => normalise(t, r));
    const ids = rows.map((r) => String(r[t.idColumn]));
    const blank = ids.filter((id) => !id).length;
    const dupes = [...new Set(ids.filter((id, i) => id && ids.indexOf(id) !== i))];
    if (blank || dupes.length) {
      ok = false;
      console.error(`✗ ${t.name}: ${blank} rows without ${t.idColumn}, duplicate ids: ${dupes.join(", ") || "none"}`);
      continue;
    }
    if (!dryRun) await db.upsert(t, rows);
    const stored = dryRun ? rows : (await db.readAll(t, { fresh: true })).map((r) => normalise(t, r));
    const a = totals(t, rows), b = totals(t, stored);
    const same = JSON.stringify(a) === JSON.stringify(b);
    if (!same) ok = false;
    console.log(`${same ? "✓" : "✗"} ${t.name.padEnd(22)} sheet ${JSON.stringify(a)}${same ? "" : `\n   supabase ${JSON.stringify(b)}`}`);
  }
  console.log(ok ? "\nAll tables match." : "\nSome tables need attention (see ✗ above).");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error("Import failed:", e?.message ?? e);
  process.exit(1);
});
