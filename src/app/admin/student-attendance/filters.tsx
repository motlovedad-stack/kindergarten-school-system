"use client";

import { useT } from "@/components/i18n";
import { useRouter } from "next/navigation";

export function Filters({ classes, classId, date, today }: { classes: { id: string; name: string }[]; classId: string; date: string; today: string }) {
  const t = useT();
  const router = useRouter();
  const go = (c: string, d: string) => router.push(`/admin/student-attendance?class=${encodeURIComponent(c)}&date=${d}`);
  return (
    <div className="mb-3 grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">
        {t("Lớp")}
        <select className="field mt-1" value={classId} onChange={(e) => go(e.target.value, date)}>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">
        {t("Ngày")}
        <input type="date" className="field mt-1" value={date} max={today} onChange={(e) => e.target.value && go(classId, e.target.value)} />
      </label>
    </div>
  );
}
