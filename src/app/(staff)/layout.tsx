import { getT } from "@/lib/i18n/server";
import { LanguageSwitch } from "@/components/i18n";
import Link from "next/link";
import { getSessionState, requirePageActor } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { logoutAction } from "@/app/actions/auth";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const actor = await requirePageActor("attendance:self");
  const s = await getSessionState();
  const canSwitch = s.status === "ok" && s.schools.length > 1;
  return (
    <div className="mx-auto min-h-dvh max-w-md bg-slate-50">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
        <Link href="/me" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white" aria-hidden>✏️</span>
          {t("Chấm công của tôi")}
        </Link>
        <div className="flex items-center gap-2">
        <LanguageSwitch />
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100" aria-label={t("Danh mục")}>{t("☰ Danh mục")}</summary>
          <nav className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-lg">
            {actor.school_name && <p className="truncate border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500">{actor.school_name}</p>}
            {canSwitch && <Link className="block px-4 py-3 hover:bg-slate-50" href="/choose-school">{t("Đổi trường")}</Link>}
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/me">{t("Hôm nay")}</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/me/history">{t("Lịch sử chấm công")}</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/admin/student-attendance">{t("Điểm danh học sinh")}</Link>
            {isAdminRole(actor.role) && <Link className="block px-4 py-3 hover:bg-slate-50" href="/admin">{t("Trang quản trị")}</Link>}
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/account/password">{t("Đổi mật khẩu")}</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/privacy">{t("Quyền riêng tư")}</Link>
            <form action={logoutAction}>
              <button className="block w-full border-t border-slate-100 px-4 py-3 text-left text-rose-600 hover:bg-rose-50">{t("Đăng xuất")}</button>
            </form>
          </nav>
        </details>
        </div>
      </header>
      <main className="px-4 pb-10 pt-4">{children}</main>
    </div>
  );
}
