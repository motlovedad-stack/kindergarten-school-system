import "server-only";

export type DataBackend = "memory" | "sheets" | "supabase";
export type AuthBackend = "local" | "supabase";

const isProd = process.env.NODE_ENV === "production";

function required(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) throw new Error(`Missing required environment variable ${name}`);
  return v.trim();
}

export function dataBackend(): DataBackend {
  const v = (process.env.DATA_BACKEND ?? (isProd ? "sheets" : "memory")) as DataBackend;
  if (v !== "memory" && v !== "sheets" && v !== "supabase") throw new Error(`Unsupported DATA_BACKEND "${v}"`);
  if (isProd && v === "memory" && process.env.ALLOW_DEMO_MODE !== "true")
    throw new Error("DATA_BACKEND=memory is not allowed in production");
  return v;
}

export function authBackend(): AuthBackend {
  const v = (process.env.AUTH_PROVIDER ?? (isProd ? "supabase" : "local")) as AuthBackend;
  if (v !== "local" && v !== "supabase") throw new Error(`Unsupported AUTH_PROVIDER "${v}"`);
  if (isProd && v === "local" && process.env.ALLOW_DEMO_MODE !== "true")
    throw new Error("AUTH_PROVIDER=local is for development only");
  return v;
}

/**
 * Multi-school switch. Off (the default): the app behaves exactly as a single-school app.
 * On: every signed-in request only sees and writes the data of the person's current school.
 * Needs a backend that stores school_id (Supabase, or memory for tests/dev). The Google Sheets
 * backend has no school column, so new schools' rows would lose their label: refuse that.
 */
export function multiSchoolEnabled(): boolean {
  const on = (process.env.MULTI_SCHOOL ?? "").trim().toLowerCase() === "true";
  if (on && dataBackend() === "sheets") throw new Error("MULTI_SCHOOL=true needs DATA_BACKEND=supabase (or memory), not sheets");
  return on;
}

/**
 * Normal screens read and write with the signed-in person's own Supabase login, so the database's
 * per-school rules (supabase/migrations/*_school_rls.sql) apply on top of the app's own checks.
 * Sign-in, password reset, account creation and the daily keep-alive still use the server's master key.
 * Needs the Supabase data and auth backends, and the school rules applied to the database first.
 */
export function dataAsUser(): boolean {
  const on = (process.env.DATA_AS_USER ?? "").trim().toLowerCase() === "true";
  if (on && (dataBackend() !== "supabase" || authBackend() !== "supabase"))
    throw new Error("DATA_AS_USER=true needs DATA_BACKEND=supabase and AUTH_PROVIDER=supabase");
  return on;
}

/**
 * Logins (e-mail addresses) that may use the owner console: list, create and pause schools.
 * Comma-separated in PLATFORM_OWNERS. Empty (the default): nobody, and the console is hidden.
 */
export function platformOwners(): string[] {
  return (process.env.PLATFORM_OWNERS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformOwnerEmail(email: string): boolean {
  return !!email && multiSchoolEnabled() && platformOwners().includes(email.trim().toLowerCase());
}

export function sheetsConfig() {
  return {
    spreadsheetId: required("GOOGLE_SPREADSHEET_ID"),
    clientEmail: required("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
    // Vercel stores multi-line keys with literal "\n"; restore real newlines.
    privateKey: required("GOOGLE_PRIVATE_KEY").replace(/\\n/g, "\n"),
  };
}

export function supabaseConfig() {
  return {
    url: required("NEXT_PUBLIC_SUPABASE_URL"),
    anonKey: required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    serviceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Maximum time since sign-in before re-login is required. */
export function sessionMaxAgeSeconds(role: "principal" | "admin" | "teacher"): number {
  if (role === "teacher") return Number(process.env.SESSION_MAX_DAYS_TEACHER ?? 14) * 86400;
  return Number(process.env.SESSION_MAX_HOURS_ADMIN ?? 12) * 3600;
}

/** Internal e-mail domain for staff without a real address. Not routable (RFC 2606). */
export { INTERNAL_EMAIL_DOMAIN_VALUE as INTERNAL_EMAIL_DOMAIN } from "./services/constants";
