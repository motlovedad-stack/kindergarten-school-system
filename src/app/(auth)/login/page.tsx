import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionState } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { LoginForm } from "./login-form";
import { Alert } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await getSessionState();
  if (s.status === "ok") redirect(isAdminRole(s.actor.role) ? "/admin" : "/me");
  const sp = await searchParams;
  return (
    <div className="space-y-4">
      {sp.expired && <Alert tone="amber">Your session has ended. Please sign in again.</Alert>}
      {sp.signed_out && <Alert tone="green">You have been signed out.</Alert>}
      {sp.reset && <Alert tone="green">Password updated. Sign in with your new password.</Alert>}
      <LoginForm />
    </div>
  );
}
