import Link from "next/link";
import { requirePageActor } from "@/lib/session";
import { isAdminRole } from "@/lib/domain/permissions";
import { logoutAction } from "@/app/actions/auth";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor("attendance:self");
  return (
    <div className="mx-auto min-h-dvh max-w-md bg-slate-50">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur">
        <Link href="/me" className="flex items-center gap-2 font-semibold text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white" aria-hidden>✏️</span>
          Chấm công của tôi
        </Link>
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100" aria-label="Danh mục">☰ Danh mục</summary>
          <nav className="absolute right-0 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-lg">
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/me">Hôm nay</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/me/history">Lịch sử chấm công</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/admin/student-attendance">Điểm danh học sinh</Link>
            {isAdminRole(actor.role) && <Link className="block px-4 py-3 hover:bg-slate-50" href="/admin">Trang quản trị</Link>}
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/account/password">Đổi mật khẩu</Link>
            <Link className="block px-4 py-3 hover:bg-slate-50" href="/privacy">Quyền riêng tư</Link>
            <form action={logoutAction}>
              <button className="block w-full border-t border-slate-100 px-4 py-3 text-left text-rose-600 hover:bg-rose-50">Đăng xuất</button>
            </form>
          </nav>
        </details>
      </header>
      <main className="px-4 pb-10 pt-4">{children}</main>
    </div>
  );
}
