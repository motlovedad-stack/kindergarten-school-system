"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction } from "@/app/actions/auth";
import { cx } from "@/components/ui";

const LINKS = [
  { href: "/admin", label: "Overview", icon: "🏠" },
  { href: "/admin/attendance", label: "Attendance", icon: "🕘" },
  { href: "/admin/staff", label: "Staff", icon: "👩‍🏫" },
  { href: "/admin/payroll", label: "Hours & payroll", icon: "💰" },
  { href: "/admin/students", label: "Students", icon: "🧒" },
  { href: "/admin/classes", label: "Classes", icon: "🏫" },
  { href: "/admin/settings", label: "Settings", icon: "⚙️" },
];

export function AdminNav({ name, role }: { name: string; role: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path.startsWith(href));
  return (
    <>
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <span className="font-semibold">School Manager</span>
        <button onClick={() => setOpen(!open)} className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-slate-100" aria-expanded={open}>☰ Menu</button>
      </div>
      <aside className={cx("border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-64 lg:shrink-0", open ? "block" : "hidden")}>
        <div className="flex h-full flex-col">
          <div className="hidden items-center gap-2 px-5 py-5 lg:flex">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white" aria-hidden>✏️</span>
            <span className="font-bold text-slate-900">School Manager</span>
          </div>
          <nav className="flex-1 space-y-1 px-3 py-2" onClick={() => setOpen(false)}>
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium", active(l.href) ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50")}>
                <span aria-hidden>{l.icon}</span>
                {l.label}
              </Link>
            ))}
            <div className="my-3 border-t border-slate-100" />
            <Link href="/me" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"><span aria-hidden>📍</span>My clock-in</Link>
            <Link href="/account/password" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"><span aria-hidden>🔑</span>Change password</Link>
          </nav>
          <div className="border-t border-slate-100 px-5 py-4">
            <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
            <p className="text-xs text-slate-500">{role}</p>
            <form action={logoutAction} className="mt-3">
              <button className="text-sm font-medium text-rose-600 hover:underline">Sign out</button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}
