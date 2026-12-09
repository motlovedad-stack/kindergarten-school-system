import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getLang, getT } from "@/lib/i18n/server";
import { LangProvider } from "@/components/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: { default: t("Quản lý trường mầm non"), template: `%s · ${t("Quản lý trường")}` },
    description: t("Điểm danh, học phí và quản lý trường mầm non"),
    robots: { index: false, follow: false },
    appleWebApp: { capable: true, title: t("Quản lý trường"), statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b8a6b",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang}>
      <body className="min-h-dvh">
        <LangProvider lang={lang}>{children}</LangProvider>
      </body>
    </html>
  );
}
