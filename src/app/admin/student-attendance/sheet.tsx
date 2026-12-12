"use client";

import { useT } from "@/components/i18n";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { saveStudentAttendanceAction } from "@/app/actions/admin";
import { saveLessonAttendanceAction } from "@/app/actions/courses";
import { Alert, cx } from "@/components/ui";
import type { StudentAttendanceStatus } from "@/lib/domain/types";

type Row = { id: string; name: string; status: StudentAttendanceStatus; note: string };

const OPTIONS: { value: StudentAttendanceStatus; label: string; on: string }[] = [
  { value: "present", label: "Có mặt", on: "bg-emerald-600 text-white border-emerald-600" },
  { value: "excused_absent", label: "Nghỉ có phép", on: "bg-amber-500 text-white border-amber-500" },
  { value: "unexcused_absent", label: "Nghỉ không phép", on: "bg-rose-600 text-white border-rose-600" },
];

/** The daily sheet of a kindergarten class, or with sessionId the sheet of one lesson of a course class. */
export function AttendanceSheet({ classId, date, sessionId, rows: initial }: { classId: string; date: string; sessionId?: string; rows: Row[] }) {
  const t = useT();
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = useMemo(() => JSON.stringify(rows) !== JSON.stringify(initial), [rows, initial]);
  const counts = useMemo(() => ({
    present: rows.filter((r) => r.status === "present").length,
    excused: rows.filter((r) => r.status === "excused_absent").length,
    unexcused: rows.filter((r) => r.status === "unexcused_absent").length,
  }), [rows]);

  const set = (id: string, patch: Partial<Row>) => {
    setMsg(null);
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  async function save() {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    try {
      const entries = rows.map((r) => ({ studentId: r.id, status: r.status, note: r.note }));
      const res = sessionId ? await saveLessonAttendanceAction({ sessionId, entries }) : await saveStudentAttendanceAction({ classId, date, entries });
      setMsg(res.ok ? { ok: true, text: t("Đã lưu điểm danh ✓") } : { ok: false, text: res.error });
      if (res.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: t("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pb-36">
      <ul className="space-y-2">
        {rows.map((r, idx) => (
          <li key={r.id} className={cx("rounded-xl border bg-white p-3 shadow-sm", r.status === "present" ? "border-slate-200" : r.status === "excused_absent" ? "border-amber-300" : "border-rose-300")}>
            <p className="mb-2 font-semibold text-slate-900"><span className="mr-1 text-slate-400">{idx + 1}.</span>{r.name}</p>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("Trạng thái của {name}", { name: r.name })}>
              {OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={r.status === o.value}
                  onClick={() => set(r.id, { status: o.value })}
                  className={cx("min-h-11 rounded-lg border px-1 text-sm font-semibold leading-tight transition active:scale-[0.97]", r.status === o.value ? o.on : "border-slate-300 bg-white text-slate-600")}
                >
                  {t(o.label)}
                </button>
              ))}
            </div>
            {r.status !== "present" && (
              <input
                className="field mt-2 py-2"
                placeholder={t("Ghi chú (tùy chọn), ví dụ: Bé sốt, mẹ báo lúc 7h")}
                value={r.note}
                maxLength={200}
                onChange={(e) => set(r.id, { note: e.target.value })}
              />
            )}
          </li>
        ))}
      </ul>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur lg:left-64">
        <div className="mx-auto max-w-2xl">
          {msg && <div className="mb-2"><Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert></div>}
          <p className="mb-2 text-center text-sm font-medium text-slate-700">
            {t("Có mặt:")} <span className="text-emerald-700">{counts.present}</span> {t("| Có phép:")} <span className="text-amber-700">{counts.excused}</span> {t("| Không phép:")} <span className="text-rose-700">{counts.unexcused}</span>
          </p>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="h-14 w-full rounded-xl bg-brand-600 text-lg font-bold text-white shadow-lg shadow-brand-600/25 transition active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? t("Đang lưu…") : dirty ? t("Lưu điểm danh •") : t("Lưu điểm danh")}
          </button>
        </div>
      </div>
    </div>
  );
}
