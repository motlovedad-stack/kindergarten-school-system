import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui";

/** Shown on a courses screen when the school has courses switched off. */
export async function CoursesOff({ admin }: { admin: boolean }) {
  const t = await getT();
  return (
    <Card className="p-5 text-sm text-slate-600">
      {t("Trường chưa bật tính năng khóa học.")}{" "}
      {admin ? <Link className="font-medium text-brand-700" href="/admin/settings">{t("Bật trong Cài đặt")}</Link> : t("Vui lòng liên hệ quản trị viên.")}
    </Card>
  );
}
