import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "./form";

export const metadata = { title: "Cài đặt" };

export default async function SettingsPage() {
  const actor = await requirePageActor("settings:manage");
  const settings = await services().settings.get(actor);
  return (
    <>
      <PageHeader title="Cài đặt" subtitle="Thông tin trường, tài khoản nhận học phí và quy định chấm công." />
      <SettingsForm s={settings} />
    </>
  );
}
