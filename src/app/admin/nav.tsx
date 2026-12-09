"use client";

import { LanguageSwitch, useT } from "@/components/i18n";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction } from "@/app/actions/auth";
import { cx } from "@/components/ui";

export type NavItem = { href: string; label: string; icon: string; divider?: boolean };

export function AdminNav({ name, role, links, school, canSwitch, owner }: { name: string; role: string; links: NavItem[]; school: string; canSwitch: boolean; owner: boolean }) {
  const t = useT();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <>
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <span className="truncate font-semibold">{school || t("Quản lý trường")}</span>
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <button onClick={() => setOpen(!open)} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-100" aria-expanded={open}>{t("☰ Danh mục")}</button>
        </div>
      </div>
      <aside className={cx("border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-64 lg:shrink-0", open ? "block" : "hidden")}>
        <div className="flex h-full flex-col">
          <div className="hidden items-center gap-2 px-5 py-5 lg:flex">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white" aria-hidden>✏️</span>
            <span className="min-w-0">
              <span className="block truncate font-bold text-slate-900">{school || t("Quản lý trường")}</span>
              {canSwitch && <Link href="/choose-school" className="text-xs font-medium text-brand-700 hover:underline">{t("Đổi trường")}</Link>}
            </span>
          </div>
          <nav className="flex-1 space-y-1 px-3 py-2" onClick={() => setOpen(false)}>
            {links.map((l) =>
              l.divider ? (
                <p key={`d-${l.label}`} className="mt-4 border-t border-slate-100 px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">{t(l.label)}</p>
              ) : (
              <Link key={l.href} href={l.href} className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium", active(l.href) ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50")}>
                <span aria-hidden>{l.icon}</span>
                {t(l.label)}
              </Link>
              ),
            )}
            <div className="my-3 border-t border-slate-100" />
            {canSwitch && <Link href="/choose-school" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 lg:hidden"><span aria-hidden>🔁</span>{t("Đổi trường")}</Link>}
            {owner && <Link href="/admin/owner" className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium", active("/admin/owner") ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50")}><span aria-hidden>🏢</span>{t("Các trường")}</Link>}
            <Link href="/me" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"><span aria-hidden>📍</span>{t("Chấm công của tôi")}</Link>
            <Link href="/account/password" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"><span aria-hidden>🔑</span>{t("Đổi mật khẩu")}</Link>
          </nav>
          <div className="border-t border-slate-100 px-5 py-4">
            <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
            <p className="text-xs text-slate-500">{role}</p>
            <LanguageSwitch className="mt-3 hidden lg:inline-flex" />
            <form action={logoutAction} className="mt-3">
              <button className="text-sm font-medium text-rose-600 hover:underline">{t("Đăng xuất")}</button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}
