import "server-only";
import path from "node:path";
import { dataBackend, sheetsConfig } from "../config";
import { MemoryDriver } from "./memory/memory-driver";
import { SheetsDriver } from "./sheets/sheets-driver";
import { createRepositories } from "./table-repos";
import type { Repositories } from "./types";

// Survive Next.js dev hot reloads.
const g = globalThis as unknown as { __repos?: Repositories; __driver?: unknown };

export function getDriver() {
  if (!g.__driver) {
    g.__driver =
      dataBackend() === "sheets"
        ? new SheetsDriver(sheetsConfig())
        : new MemoryDriver(process.env.DEMO_DATA_FILE ?? path.join(process.cwd(), ".data", "demo-db.json"));
  }
  return g.__driver as SheetsDriver | MemoryDriver;
}

export function getRepos(): Repositories {
  if (!g.__repos) g.__repos = createRepositories(getDriver());
  return g.__repos;
}

export type { Repositories } from "./types";
