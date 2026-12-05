import { requirePageActor, services } from "@/lib/session";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "./form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const actor = await requirePageActor("settings:manage");
  const settings = await services().settings.get(actor);
  return (
    <>
      <PageHeader title="School settings" subtitle="Location verification and attendance rules." />
      <SettingsForm s={settings} />
    </>
  );
}
