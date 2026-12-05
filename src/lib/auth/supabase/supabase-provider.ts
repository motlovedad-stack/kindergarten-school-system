import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { AuthProvider, AuthSession } from "../types";
import { appUrl, supabaseConfig } from "../../config";
import { log, errorInfo } from "../../logger";

/** Request-scoped client bound to the user's auth cookies. */
export async function supabaseServerClient() {
  const cfg = supabaseConfig();
  const store = await cookies();
  return createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component render: cookies are read-only there. proxy.ts refreshes them.
        }
      },
    },
  });
}

let admin: SupabaseClient | undefined;
/** Service-role client. Server only; never import from client components. */
function adminClient(): SupabaseClient {
  if (!admin) {
    const cfg = supabaseConfig();
    admin = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

/** Throwaway client with no cookie storage, for verifying a password without touching the session. */
function statelessClient(): SupabaseClient {
  const cfg = supabaseConfig();
  return createClient(cfg.url, cfg.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export class SupabaseAuthProvider implements AuthProvider {
  async signIn(email: string, password: string) {
    const sb = await supabaseServerClient();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      if (error && error.status && error.status >= 500) log.error("auth.signin_error", errorInfo(error));
      return { ok: false as const };
    }
    return { ok: true as const, authUserId: data.user.id };
  }

  async signOut() {
    const sb = await supabaseServerClient();
    // "local" revokes this device's refresh token; use "global" to sign out everywhere.
    await sb.auth.signOut({ scope: "local" });
  }

  async getSession(): Promise<AuthSession | null> {
    const sb = await supabaseServerClient();
    // getClaims verifies the JWT signature (locally with asymmetric keys, otherwise via the Auth server).
    const { data, error } = await sb.auth.getClaims();
    if (error || !data?.claims?.sub) return null;
    const claims = data.claims as { sub: string; iat?: number; amr?: Array<{ timestamp?: number } | string> };
    const stamps = (claims.amr ?? [])
      .map((e) => (typeof e === "object" ? e.timestamp : undefined))
      .filter((t): t is number => typeof t === "number");
    return { authUserId: claims.sub, signedInAt: stamps.length ? Math.min(...stamps) : claims.iat ?? 0 };
  }

  async verifyPassword(email: string, password: string) {
    const client = statelessClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (data?.session) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return !error && !!data.user;
  }

  async updatePassword(authUserId: string, newPassword: string) {
    const { error } = await adminClient().auth.admin.updateUserById(authUserId, { password: newPassword });
    if (error) throw new Error(error.message);
  }

  async adminCreateUser(email: string, password: string) {
    const { data, error } = await adminClient().auth.admin.createUser({
      email,
      password,
      email_confirm: true, // admin-provisioned: no confirmation mail needed
    });
    if (error || !data.user) throw new Error(error?.message ?? "Could not create the account");
    return data.user.id;
  }

  async adminUpdateEmail(authUserId: string, email: string) {
    const { error } = await adminClient().auth.admin.updateUserById(authUserId, { email, email_confirm: true });
    if (error) throw new Error(error.message);
  }

  async adminSetDisabled(authUserId: string, disabled: boolean) {
    // A ban blocks sign-in and token refresh; existing access tokens expire within the JWT lifetime,
    // and the app also checks account_status on every request.
    const { error } = await adminClient().auth.admin.updateUserById(authUserId, {
      ban_duration: disabled ? "876000h" : "none",
    });
    if (error) throw new Error(error.message);
  }

  async sendPasswordReset(email: string) {
    const { error } = await statelessClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${appUrl()}/reset-password`,
    });
    if (error) log.warn("auth.reset_send_failed", { status: error.status });
  }

  async completePasswordReset(tokenHash: string, newPassword: string) {
    // Reset e-mail template links to /reset-password?token_hash=...&type=recovery (see docs/DEPLOYMENT.md).
    const client = statelessClient();
    const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    if (error || !data.user) return null;
    const { error: upd } = await adminClient().auth.admin.updateUserById(data.user.id, { password: newPassword });
    if (upd) return null;
    return data.user.id;
  }

  async ping() {
    await adminClient().auth.admin.listUsers({ page: 1, perPage: 1 });
  }
}
