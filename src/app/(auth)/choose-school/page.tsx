import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionState } from "@/lib/session";
import { chooseSchoolAction } from "@/app/actions/auth";
import { Card } from "@/components/ui";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Chọn trường") };
}

export default async function ChooseSchoolPage() {
  const t = await getT();
  const s = await getSessionState();
  if (s.status === "anonymous") redirect("/login");
  if (s.status === "expired") redirect("/logout?reason=expired");
  if (s.schools.length < 2) redirect("/");
  return (
    <Card className="p-6">
      <h1 className="mb-1 text-xl font-bold text-slate-900">{t("Chọn trường")}</h1>
      <p className="mb-5 text-sm text-slate-500">{t("Bạn làm việc ở nhiều trường. Chọn trường để tiếp tục.")}</p>
      <div className="space-y-2">
        {s.schools.map((sc) => (
          <form key={sc.school_id} action={chooseSchoolAction}>
            <input type="hidden" name="school_id" value={sc.school_id} />
            <button
              className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition hover:border-brand-400 hover:bg-brand-50 ${sc.school_id === s.actor.school_id ? "border-brand-300 bg-brand-50/60" : "border-slate-200 bg-white"}`}
            >
              <span>{sc.name}</span>
              {sc.school_id === s.actor.school_id && <span className="text-xs font-medium text-brand-700">{t("Đang chọn")}</span>}
            </button>
          </form>
        ))}
      </div>
      <p className="mt-5 text-center text-sm">
        <Link href="/logout" className="font-medium text-slate-500 hover:underline">{t("Đăng xuất")}</Link>
      </p>
    </Card>
  );
}
