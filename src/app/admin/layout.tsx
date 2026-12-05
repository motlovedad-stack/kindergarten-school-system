import { requirePageActor } from "@/lib/session";
import { AdminNav } from "./nav";
import { ROLE_LABEL } from "@/lib/domain/permissions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor("attendance:manage");
  return (
    <div className="min-h-dvh lg:flex">
      <AdminNav name={actor.full_name} role={ROLE_LABEL[actor.role]} />
      <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">{children}</main>
    </div>
  );
}
