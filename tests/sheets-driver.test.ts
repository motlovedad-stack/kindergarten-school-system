import { describe, expect, it } from "vitest";
import type { sheets_v4 } from "@googleapis/sheets";
import { SheetsDriver, withRetry } from "@/lib/repositories/sheets/sheets-driver";
import { createRepositories } from "@/lib/repositories/table-repos";
import { TABLES } from "@/lib/repositories/schema";
import { StorageUnavailableError } from "@/lib/repositories/driver";

/** A tiny fake of the Sheets values API backed by 2D arrays, enough to exercise the driver. */
function fakeSheets(initial: Record<string, unknown[][]> = {}) {
  const tabs: Record<string, unknown[][]> = JSON.parse(JSON.stringify(initial));
  const calls: string[] = [];
  const parse = (range: string) => {
    const m = range.match(/^'((?:[^']|'')+)'!(.*)$/)!;
    return { tab: m[1].replace(/''/g, "'"), a1: m[2] };
  };
  const colIdx = (letters: string) => letters.split("").reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const api = {
    spreadsheets: {
      get: async () => ({ data: { sheets: Object.keys(tabs).map((title) => ({ properties: { title } })) } }),
      batchUpdate: async ({ requestBody }: { requestBody: { requests: { addSheet: { properties: { title: string } } }[] } }) => {
        for (const r of requestBody.requests) tabs[r.addSheet.properties.title] = [];
        return { data: {} };
      },
      values: {
        get: async ({ range }: { range: string }) => {
          calls.push(`get ${range}`);
          const { tab, a1 } = parse(range);
          const rows = tabs[tab] ?? [];
          if (a1 === "1:1") return { data: { values: rows.slice(0, 1) } };
          const col = a1.match(/^([A-Z]+):\1$/);
          if (col) return { data: { values: rows.map((r) => [r[colIdx(col[1])] ?? ""]) } };
          return { data: { values: rows } };
        },
        append: async ({ range, requestBody, valueInputOption }: { range: string; valueInputOption: string; requestBody: { values: unknown[][] } }) => {
          calls.push(`append ${valueInputOption}`);
          tabs[parse(range).tab].push(...requestBody.values);
          return { data: {} };
        },
        update: async ({ range, requestBody }: { range: string; requestBody: { values: unknown[][] } }) => {
          calls.push(`update ${range}`);
          const { tab, a1 } = parse(range);
          const row = Number(a1.match(/^A?(\d+)/)?.[1] ?? a1.match(/(\d+)/)![1]);
          tabs[tab][row - 1] = requestBody.values[0];
          return { data: {} };
        },
      },
    },
  };
  return { api: api as unknown as sheets_v4.Sheets, tabs, calls };
}

const cfg = { spreadsheetId: "x", clientEmail: "x", privateKey: "x", cacheTtlMs: 0 };

describe("SheetsDriver", () => {
  it("initializes tabs and headers idempotently", async () => {
    const f = fakeSheets({ Staff: [["staff_id", "full_name", "custom_col"]] });
    const d = new SheetsDriver(cfg, f.api);
    const report = await d.initialize(Object.values(TABLES));
    expect(report.some((r) => r.includes("created tab Attendance"))).toBe(true);
    expect(f.tabs.Staff[0].slice(0, 3)).toEqual(["staff_id", "full_name", "custom_col"]); // keeps existing order
    expect(f.tabs.Staff[0]).toContain("hourly_rate");
    expect(await d.initialize(Object.values(TABLES))).toEqual([]);
  });

  it("maps rows by header name, appends RAW and updates the right row by ID", async () => {
    const f = fakeSheets();
    const d = new SheetsDriver(cfg, f.api);
    await d.initialize(Object.values(TABLES));
    // Admin reorders columns by hand: driver must still work.
    const hdr = f.tabs.Classes[0] as string[];
    f.tabs.Classes[0] = [...hdr].reverse();
    const repos = createRepositories(d);
    await repos.classes.create({ class_id: "CLS-1", class_name: "Stars", age_group: "4-5", assigned_teacher: "", status: "active", default_tuition_fee: 0, default_meal_fee_per_day: 0 });
    await repos.classes.create({ class_id: "CLS-2", class_name: "=HYPERLINK(\"x\")", age_group: "", assigned_teacher: "", status: "active", default_tuition_fee: 0, default_meal_fee_per_day: 0 });
    expect(f.calls).toContain("append RAW");
    const updated = await repos.classes.update("CLS-2", { class_name: "Moons" });
    expect(updated.class_name).toBe("Moons");
    const list = await repos.classes.list();
    expect(list.map((c) => c.class_name)).toEqual(["Stars", "Moons"]);
    expect(f.calls.some((c) => c.startsWith("update 'Classes'!A3:"))).toBe(true);
  });

  it("skips blank rows and decodes numbers", async () => {
    const f = fakeSheets();
    const d = new SheetsDriver(cfg, f.api);
    await d.initialize([TABLES.payroll]);
    const h = f.tabs.Payroll_Summary[0] as string[];
    f.tabs.Payroll_Summary.push([], h.map((c) => (c === "payroll_id" ? "PAY-1" : c === "approved_minutes" ? 90 : "")));
    const rows = await createRepositories(d).payroll.list();
    expect(rows.length).toBe(1);
    expect(rows[0].approved_minutes).toBe(90);
  });

  it("refuses to run when required columns are missing", async () => {
    const f = fakeSheets({ Classes: [["class_id"]] });
    const d = new SheetsDriver(cfg, f.api);
    await expect(d.readAll(TABLES.classes)).rejects.toThrow(/sheets:init/);
  });
});

describe("withRetry", () => {
  it("retries temporary failures then succeeds", async () => {
    let n = 0;
    const res = await withRetry("t", async () => {
      if (++n < 3) throw Object.assign(new Error("rate"), { response: { status: 429 } });
      return "ok";
    });
    expect(res).toBe("ok");
    expect(n).toBe(3);
  }, 10000);
  it("does not retry permanent errors", async () => {
    let n = 0;
    await expect(withRetry("t", async () => { n++; throw Object.assign(new Error("forbidden"), { response: { status: 403 } }); })).rejects.toThrow("forbidden");
    expect(n).toBe(1);
  });
  it("gives up with StorageUnavailableError", async () => {
    await expect(withRetry("t", async () => { throw Object.assign(new Error("down"), { code: "ECONNRESET" }); }, 2)).rejects.toBeInstanceOf(StorageUnavailableError);
  });
});
