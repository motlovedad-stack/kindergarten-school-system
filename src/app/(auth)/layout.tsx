import { getT } from "@/lib/i18n/server";
import { LanguageSwitch } from "@/components/i18n";
import Link from "next/link";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-slate-50 px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-2xl text-white shadow-lg shadow-brand-600/20" aria-hidden>
          ✏️
        </div>
        <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">{t("Quản lý trường mầm non")}</p>
      </div>
      <div className="w-full max-w-sm">{children}</div>
      <LanguageSwitch className="mt-6" />
      <p className="mt-8 text-xs text-slate-500">
        <Link href="/privacy" className="underline underline-offset-2">{t("Chính sách quyền riêng tư & vị trí")}</Link>
      </p>
    </main>
  );
}
