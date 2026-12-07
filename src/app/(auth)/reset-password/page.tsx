import { ResetForm } from "./reset-form";
import { Alert, Card } from "@/components/ui";
import Link from "next/link";

export const metadata = { title: "Đặt mật khẩu mới" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // Local dev provider uses ?token=, Supabase recovery e-mails use ?token_hash=
  const token = sp.token_hash ?? sp.token ?? "";
  if (!token)
    return (
      <Card className="space-y-4 p-6">
        <Alert>Liên kết đặt lại không hợp lệ. Vui lòng yêu cầu liên kết mới.</Alert>
        <Link href="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">Yêu cầu liên kết mới</Link>
      </Card>
    );
  return <ResetForm token={token} />;
}
