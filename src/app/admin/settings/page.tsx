import { getT } from "@/lib/i18n/server";
import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "./form";
import { CoursesSwitch } from "./courses-switch";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Cài đặt") };
}

export default async function SettingsPage() {
  const t = await getT();
  const actor = await requirePageActor("settings:manage");
  const settings = await services(actor).settings.get(actor);
  return (
    <>
      <PageHeader title={t("Cài đặt")} subtitle={t("Thông tin trường, tài khoản nhận học phí và quy định chấm công.")} />
      <SettingsForm s={settings} />
      <CoursesSwitch on={settings.courses_enabled} unexcusedUsesLesson={settings.unexcused_uses_session} />
    </>
  );
}
