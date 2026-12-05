/**
 * Creates the Google Sheets tabs and header rows the app needs. Safe to run repeatedly:
 * it only adds missing tabs/columns and never deletes or reorders data.
 *   npm run sheets:init
 */
import { SheetsDriver } from "../src/lib/repositories/sheets/sheets-driver";
import { TABLES } from "../src/lib/repositories/schema";
import { sheetsConfig } from "../src/lib/config";

async function main() {
  const driver = new SheetsDriver(sheetsConfig());
  const report = await driver.initialize(Object.values(TABLES));
  console.log(report.length ? report.join("\n") : "All tabs and columns already exist.");
  console.log("Done. Tip: delete the default 'Sheet1' tab if it is empty.");
}

main().catch((e) => {
  console.error("Failed:", e?.message ?? e);
  console.error("Check GOOGLE_SPREADSHEET_ID, the service account key, and that the sheet is shared with the service account as Editor.");
  process.exit(1);
});
