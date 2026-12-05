import { ResetForm } from "./reset-form";
import { Alert, Card } from "@/components/ui";
import Link from "next/link";

export const metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Local dev provider uses ?token=, Supabase recovery e-mails use ?token_hash=
  const token = sp.token_hash ?? sp.token ?? "";
  if (!token)
    return (
      <Card className="space-y-4 p-6">
        <Alert>This reset link is incomplete. Please request a new one.</Alert>
        <Link href="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">Request a new link</Link>
      </Card>
    );
  return <ResetForm token={token} />;
}
