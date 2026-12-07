import { getT } from "@/lib/i18n/server";
import { requirePageActor } from "@/lib/session";
import { ChangePasswordForm } from "./form";
import { Alert, Card } from "@/components/ui";
import Link from "next/link";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Đổi mật khẩu") };
}

export default async function ChangePasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor(undefined, { allowPendingPasswordChange: true });
  const required = (await searchParams).required === "1";
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <Card className="p-6">
        <h1 className="mb-1 text-xl font-bold">{t("Đổi mật khẩu")}</h1>
        <p className="mb-4 text-sm text-slate-500">{t("Đăng nhập với tên {name}", { name: actor.username })}</p>
        {required && <div className="mb-4"><Alert tone="amber">{t("Vui lòng đặt mật khẩu riêng của bạn trước khi tiếp tục.")}</Alert></div>}
        <ChangePasswordForm required={required} />
      </Card>
      {!required && <Link href="/" className="mt-4 text-center text-sm text-brand-700 hover:underline">{t("Quay lại")}</Link>}
    </main>
  );
}
