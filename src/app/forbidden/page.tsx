import { getT } from "@/lib/i18n/server";
import { LinkButton, Card } from "@/components/ui";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Không có quyền") };
}

export default async function Forbidden() {
  const t = await getT();
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="max-w-sm p-6 text-center">
        <h1 className="text-lg font-bold">{t("Bạn không có quyền truy cập trang này")}</h1>
        <p className="mt-2 text-sm text-slate-500">{t("Nếu bạn nghĩ đây là nhầm lẫn, hãy liên hệ quản trị viên của trường.")}</p>
        <LinkButton href="/" className="mt-5">{t("Về trang của tôi")}</LinkButton>
      </Card>
    </main>
  );
}
