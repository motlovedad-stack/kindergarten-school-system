import "server-only";
import path from "node:path";
import { dataBackend, sheetsConfig, supabaseConfig } from "../config";
import { MemoryDriver } from "./memory/memory-driver";
import { SheetsDriver } from "./sheets/sheets-driver";
import { SupabaseDriver } from "./supabase/supabase-driver";
import { createRepositories } from "./table-repos";
import type { Repositories } from "./types";

// Survive Next.js dev hot reloads.
const g = globalThis as unknown as { __repos?: Repositories; __driver?: unknown };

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

export function getRepos(): Repositories {
  if (!g.__repos) g.__repos = createRepositories(getDriver());
  return g.__repos;
}

export type { Repositories } from "./types";
