import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import type { AuthProvider, AuthSession } from "../types";
import { appUrl } from "../../config";
import { log } from "../../logger";

/**
 * DEVELOPMENT-ONLY auth provider so the app can be tried without Supabase.
 * Passwords are hashed with scrypt and kept in .data/dev-auth.json (never in Google Sheets).
 * config.ts refuses to select this provider in production.
 */
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "sms_dev_session";
const SESSION_TTL_S = 14 * 86400;

interface DevAccount {
  id: string;
  email: string;
  hash: string; // salt:hash hex
  disabled: boolean;
}
interface DevStore {
  accounts: DevAccount[];
  resetTokens: { token: string; id: string; exp: number }[];
}

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s && process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is required");
  return s || "dev-only-insecure-secret-change-me";
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [saltHex, keyHex] = stored.split(":");
  if (!saltHex || !keyHex) return false;
  const key = await scrypt(pw, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeSession(s: { sub: string; iat: number; exp: number }): string {
  const p = Buffer.from(JSON.stringify(s)).toString("base64url");
  return `${p}.${sign(p)}`;
}

export function decodeSession(token: string | undefined): { sub: string; iat: number; exp: number } | null {
  if (!token) return null;
  const [p, sig] = token.split(".");
  if (!p || !sig) return null;
  const expected = Buffer.from(sign(p));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(p, "base64url").toString());
    if (typeof s.exp !== "number" || s.exp < Date.now() / 1000) return null;
    return s;
  } catch {
    return null;
  }
}

export class LocalAuthProvider implements AuthProvider {
  private file = process.env.DEV_AUTH_FILE ?? path.join(process.cwd(), ".data", "dev-auth.json");

  private load(): DevStore {
    if (!fs.existsSync(this.file)) return { accounts: [], resetTokens: [] };
    return JSON.parse(fs.readFileSync(this.file, "utf8"));
  }
  private save(s: DevStore) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(s, null, 1));
  }
  private byEmail(s: DevStore, email: string) {
    return s.accounts.find((a) => a.email.toLowerCase() === email.trim().toLowerCase());
  }

  async signIn(email: string, password: string) {
    const acct = this.byEmail(this.load(), email);
    // Hash anyway on unknown accounts to keep timing similar.
    const ok = acct ? await checkPassword(password, acct.hash) : (await hashPassword(password), false);
    if (!acct || !ok || acct.disabled) return { ok: false as const };
    const now = Math.floor(Date.now() / 1000);
    (await cookies()).set(COOKIE, encodeSession({ sub: acct.id, iat: now, exp: now + SESSION_TTL_S }), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_S,
    });
    return { ok: true as const, authUserId: acct.id };
  }

  async signOut() {
    (await cookies()).delete(COOKIE);
  }

  async getSession(): Promise<AuthSession | null> {
    const s = decodeSession((await cookies()).get(COOKIE)?.value);
    if (!s) return null;
    const acct = this.load().accounts.find((a) => a.id === s.sub);
    if (!acct || acct.disabled) return null;
    return { authUserId: s.sub, signedInAt: s.iat };
  }

  async verifyPassword(email: string, password: string) {
    const acct = this.byEmail(this.load(), email);
    return !!acct && (await checkPassword(password, acct.hash));
  }

  async updatePassword(authUserId: string, newPassword: string) {
    const s = this.load();
    const acct = s.accounts.find((a) => a.id === authUserId);
    if (!acct) throw new Error("Account not found");
    acct.hash = await hashPassword(newPassword);
    this.save(s);
  }

  async adminCreateUser(email: string, password: string) {
    const s = this.load();
    if (this.byEmail(s, email)) throw new Error("An account with this e-mail already exists");
    const id = randomUUID();
    s.accounts.push({ id, email: email.trim().toLowerCase(), hash: await hashPassword(password), disabled: false });
    this.save(s);
    return id;
  }

  async adminUpdateEmail(authUserId: string, email: string) {
    const s = this.load();
    const acct = s.accounts.find((a) => a.id === authUserId);
    if (!acct) throw new Error("Account not found");
    const clash = this.byEmail(s, email);
    if (clash && clash.id !== authUserId) throw new Error("An account with this e-mail already exists");
    acct.email = email.trim().toLowerCase();
    this.save(s);
  }

  async adminSetDisabled(authUserId: string, disabled: boolean) {
    const s = this.load();
    const acct = s.accounts.find((a) => a.id === authUserId);
    if (acct) {
      acct.disabled = disabled;
      this.save(s);
    }
  }

  async sendPasswordReset(email: string) {
    const s = this.load();
    const acct = this.byEmail(s, email);
    if (!acct) return;
    const token = randomBytes(24).toString("base64url");
    s.resetTokens = s.resetTokens.filter((t) => t.exp > Date.now());
    s.resetTokens.push({ token, id: acct.id, exp: Date.now() + 3600_000 });
    this.save(s);
    // Dev only: there is no mail server, so print the link to the server console.
    log.info("dev.password_reset_link", { url: `${appUrl()}/reset-password?token=${token}` });
  }

  async completePasswordReset(token: string, newPassword: string) {
    const s = this.load();
    const entry = s.resetTokens.find((t) => t.token === token && t.exp > Date.now());
    if (!entry) return null;
    s.resetTokens = s.resetTokens.filter((t) => t.token !== token);
    const acct = s.accounts.find((a) => a.id === entry.id);
    if (!acct) return null;
    acct.hash = await hashPassword(newPassword);
    this.save(s);
    return acct.id;
  }

  async ping() {}
}
