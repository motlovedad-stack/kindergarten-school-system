import "server-only";
import path from "node:path";
import { dataBackend, multiSchoolEnabled, sheetsConfig, supabaseConfig } from "../config";
import { MemoryDriver } from "./memory/memory-driver";
import { SheetsDriver } from "./sheets/sheets-driver";
import { SupabaseDriver } from "./supabase/supabase-driver";
import { createRepositories } from "./table-repos";
import { createDirectory, type Directory } from "./directory";
import type { Repositories } from "./types";

// Survive Next.js dev hot reloads.
const g = globalThis as unknown as { __repos?: Repositories; __driver?: unknown; __directory?: Directory };

export function getDriver() {
  if (!g.__driver) {
    const backend = dataBackend();
    g.__driver =
      backend === "supabase"
        ? new SupabaseDriver(supabaseConfig())
        : backend === "sheets"
          ? new SheetsDriver(sheetsConfig())
          : new MemoryDriver(process.env.DEMO_DATA_FILE ?? path.join(process.cwd(), ".data", "demo-db.json"));
  }
  return g.__driver as SupabaseDriver | SheetsDriver | MemoryDriver;
}

/**
 * Unscoped repositories over ALL schools. Only for setup scripts, the demo seed and single-school mode.
 * Request code must use getDirectory().reposFor(actor.school_id) (via services(actor) in lib/session).
 */
export function getRepos(): Repositories {
  if (!g.__repos) g.__repos = createRepositories(getDriver());
  return g.__repos;
}

export function getDirectory(): Directory {
  if (!g.__directory) g.__directory = createDirectory(getDriver(), multiSchoolEnabled());
  return g.__directory;
}

export type { Repositories } from "./types";
export type { Directory, Membership } from "./directory";
export { DEFAULT_SCHOOL_ID } from "./scoped-driver";
