/**
 * Authentication provider abstraction. The app never stores or sees password hashes;
 * credentials live in the provider (Supabase in production).
 */
export interface AuthSession {
  authUserId: string;
  /** epoch seconds of the original sign-in (used for max-session-age enforcement) */
  signedInAt: number;
}

export interface AuthProvider {
  /** Verifies credentials and, on success, sets the session cookie. */
  signIn(email: string, password: string): Promise<{ ok: true; authUserId: string } | { ok: false }>;
  signOut(): Promise<void>;
  getSession(): Promise<AuthSession | null>;
  /** Checks a password without changing the current session's identity. */
  verifyPassword(email: string, password: string): Promise<boolean>;
  updatePassword(authUserId: string, newPassword: string): Promise<void>;
  adminCreateUser(email: string, password: string): Promise<string>;
  adminUpdateEmail(authUserId: string, email: string): Promise<void>;
  adminSetDisabled(authUserId: string, disabled: boolean): Promise<void>;
  /** Sends (or in dev, logs) a reset link pointing at `${appUrl}/reset-password`. */
  sendPasswordReset(email: string): Promise<void>;
  /** Completes a reset using the token/code from the link. Returns the auth user id. */
  completePasswordReset(token: string, newPassword: string): Promise<string | null>;
  /** A cheap call that proves the provider is reachable (used by the keep-alive cron). */
  ping(): Promise<void>;
}

export const PASSWORD_MIN_LENGTH = 8;
