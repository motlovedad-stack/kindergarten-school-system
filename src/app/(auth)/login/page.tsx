import { getT } from "@/lib/i18n/server";
import { redirect } from "next/navigation";
import { getSessionState } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { LoginForm } from "./login-form";
import { Alert } from "@/components/ui";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Đăng nhập") };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const s = await getSessionState();
  if (s.status === "ok") redirect(isAdminRole(s.actor.role) ? "/admin" : "/me");
  const sp = await searchParams;
  return (
    <div className="space-y-4">
      {sp.expired && <Alert tone="amber">{t("Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.")}</Alert>}
      {sp.signed_out && <Alert tone="green">{t("Bạn đã đăng xuất.")}</Alert>}
      {sp.reset && <Alert tone="green">{t("Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.")}</Alert>}
      <LoginForm />
    </div>
  );
}
