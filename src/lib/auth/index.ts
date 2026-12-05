import "server-only";
import { authBackend } from "../config";
import type { AuthProvider } from "./types";
import { LocalAuthProvider } from "./local/local-provider";
import { SupabaseAuthProvider } from "./supabase/supabase-provider";

let provider: AuthProvider | undefined;
export function getAuthProvider(): AuthProvider {
  if (!provider) provider = authBackend() === "supabase" ? new SupabaseAuthProvider() : new LocalAuthProvider();
  return provider;
}
