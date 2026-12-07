import { getT } from "@/lib/i18n/server";
import { ResetForm } from "./reset-form";
import { Alert, Card } from "@/components/ui";
import Link from "next/link";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Đặt mật khẩu mới") };
}

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const sp = await searchParams;
  // Local dev provider uses ?token=, Supabase recovery e-mails use ?token_hash=
  const token = sp.token_hash ?? sp.token ?? "";
  if (!token)
    return (
      <Card className="space-y-4 p-6">
        <Alert>{t("Liên kết đặt lại không hợp lệ. Vui lòng yêu cầu liên kết mới.")}</Alert>
        <Link href="/forgot-password" className="text-sm font-medium text-brand-700 hover:underline">{t("Yêu cầu liên kết mới")}</Link>
      </Card>
    );
  return <ResetForm token={token} />;
}
