"use client";

import { useT } from "@/components/i18n";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { editInvoiceAction, generateInvoicesAction, setInvoicePaidAction } from "@/app/actions/admin";
import { Alert, Badge, Button, Card, EmptyState, Field } from "@/components/ui";
import type { Invoice } from "@/lib/domain/types";
import type { InvoiceLine } from "@/lib/domain/courses";
import { currencyLabel, formatMoney } from "@/lib/domain/locale";

export type BillingItem = Invoice & { studentName: string; className: string; parentPhone: string; memo: string; qrUrl: string | null; message: string; lines: InvoiceLine[] };

const coursesTotal = (i: BillingItem) => i.lines.reduce((s, l) => s + l.amount, 0);

/** How this center is paid: its currency, and its own QR picture and instructions when it doesn't use VietQR. */
export interface PaySettings {
  country: string;
  currency: string;
  /** The center's own QR (data:image URL), shown for every invoice. Empty with VietQR. */
  ownQr: string;
  instructions: string;
}

export function GenerateButton({ month, label, missing }: { month: string; label: string; missing: number }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const res = await generateInvoicesAction(month).catch(() => ({ ok: false as const, error: t("Không kết nối được máy chủ.") }));
    setBusy(false);
    if (res.ok && res.data) {
      const d = res.data as { created: number; skippedExisting: number; skippedNoClass: string[]; linesAdded?: number; skippedPaid?: number };
      const parts = [t("Đã tạo {n} hóa đơn mới", { n: d.created })];
      if (d.skippedExisting) parts.push(t("bỏ qua {n} bé đã có hóa đơn", { n: d.skippedExisting }));
      if (d.linesAdded) parts.push(t("thêm {n} dòng học phí khóa học", { n: d.linesAdded }));
      if (d.skippedPaid) parts.push(t("{n} hóa đơn đã đóng nên không thêm học phí khóa học", { n: d.skippedPaid }));
      let text = parts.join(", ");
      if (d.skippedNoClass.length) text += ". " + t("Chưa xếp lớp: {names}", { names: d.skippedNoClass.join(", ") });
      setMsg({ ok: true, text: text + "." });
      router.refresh();
    } else if (!res.ok) setMsg({ ok: false, text: res.error });
  }
  return (
    <div className="flex flex-col items-end gap-2">
      <Button onClick={run} disabled={busy}>{busy ? t("Đang tạo…") : label}</Button>
      {missing > 0 && !msg && <span className="text-xs text-slate-500">{t("{n} bé đang học chưa có hóa đơn tháng này", { n: missing })}</span>}
      {msg && <span className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-rose-600"}>{msg.text}</span>}
    </div>
  );
}

function StatusBadge({ i }: { i: BillingItem }) {
  const t = useT();
  return i.status === "paid" ? <Badge tone="green">{t("Đã đóng")}</Badge> : <Badge tone="amber">{t("Chưa đóng")}</Badge>;
}

export function BillingTable({ items, emptyText, pay }: { items: BillingItem[]; emptyText: string; pay: PaySettings }) {
  const t = useT();
  const money = (n: number) => formatMoney(n, pay.currency);
  const [notice, setNotice] = useState<BillingItem | null>(null);
  const [editing, setEditing] = useState<BillingItem | null>(null);
  if (items.length === 0) return <Card><EmptyState>{emptyText}</EmptyState></Card>;
  return (
    <>
      {/* Desktop table */}
      <Card className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm [&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-xs [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-500">
            <thead><tr><th>{t("Học sinh")}</th><th>{t("Lớp")}</th><th className="text-right">{t("Học phí")}</th><th className="text-right">{t("Tiền ăn")}</th><th className="text-right">{t("Trừ ăn tháng trước")}</th><th className="text-right">{t("Tổng phải thu")}</th><th>{t("Trạng thái")}</th><th>{t("Thao tác")}</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="font-medium">{i.studentName}</td>
                  <td>{i.className}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{money(i.tuition_fee)}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{money(i.meal_fee_total)}<div className="text-xs text-slate-500">{t("{n} ngày", { n: i.meal_days_standard })}</div></td>
                  <td className="whitespace-nowrap text-right tabular-nums">{i.meal_deduction_amount ? `-${money(i.meal_deduction_amount)}` : money(0)}<div className="text-xs text-slate-500">({t("{n} ngày", { n: i.prev_month_excused_days })})</div></td>
                  <td className="whitespace-nowrap text-right font-semibold tabular-nums">{money(i.total_amount)}{i.other_fee ? <div className="text-xs font-normal text-slate-500">{t("gồm phụ phí {v}", { v: money(i.other_fee) })}</div> : null}{i.lines.length ? <div className="text-xs font-normal text-slate-500">{t("gồm học phí khóa học {v}", { v: money(coursesTotal(i)) })}</div> : null}</td>
                  <td><StatusBadge i={i} /></td>
                  <td><Actions i={i} onNotice={() => setNotice(i)} onEdit={() => setEditing(i)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {/* Mobile cards */}
      <ul className="space-y-2 md:hidden">
        {items.map((i) => (
          <li key={i.id}>
            <Card className="p-3">
              <div className="flex items-start justify-between gap-2">
                <div><p className="font-semibold">{i.studentName}</p><p className="text-xs text-slate-500">{i.className}</p></div>
                <StatusBadge i={i} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <span className="text-slate-500">{t("Học phí")}</span><span className="text-right tabular-nums">{money(i.tuition_fee)}</span>
                <span className="text-slate-500">{t("Tiền ăn ({n} ngày)", { n: i.meal_days_standard })}</span><span className="text-right tabular-nums">{money(i.meal_fee_total)}</span>
                <span className="text-slate-500">{t("Trừ ăn ({n} ngày)", { n: i.prev_month_excused_days })}</span><span className="text-right tabular-nums">-{money(i.meal_deduction_amount)}</span>
                {i.other_fee ? <><span className="text-slate-500">{t("Phụ phí")}</span><span className="text-right tabular-nums">{money(i.other_fee)}</span></> : null}
                {i.lines.map((l) => <span key={l.line_id} className="contents"><span className="text-slate-500">{l.description}</span><span className="text-right tabular-nums">{money(l.amount)}</span></span>)}
                <span className="font-semibold">{t("Tổng phải thu")}</span><span className="text-right font-bold tabular-nums">{money(i.total_amount)}</span>
              </div>
              <div className="mt-3"><Actions i={i} onNotice={() => setNotice(i)} onEdit={() => setEditing(i)} /></div>
            </Card>
          </li>
        ))}
      </ul>
      {notice && <NoticeModal i={notice} pay={pay} onClose={() => setNotice(null)} />}
      {editing && <EditModal i={editing} pay={pay} onClose={() => setEditing(null)} />}
    </>
  );
}

function Actions({ i, onNotice, onEdit }: { i: BillingItem; onNotice: () => void; onEdit: () => void }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function toggle() {
    setBusy(true);
    setErr("");
    const res = await setInvoicePaidAction(i.id, i.status !== "paid").catch(() => ({ ok: false as const, error: t("Lỗi kết nối") }));
    setBusy(false);
    if (!res.ok) setErr(res.error);
    else router.refresh();
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      <button onClick={onNotice} className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700">{t("Gửi báo phí")}</button>
      {i.status !== "paid" && <button onClick={onEdit} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">{t("Sửa")}</button>}
      <button onClick={toggle} disabled={busy} className={i.status === "paid" ? "rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100" : "rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"}>
        {busy ? "…" : i.status === "paid" ? t("Hoàn tác") : t("Đánh dấu Đã đóng")}
      </button>
      {err && <span className="w-full text-xs text-rose-600">{err}</span>}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label={t("Đóng")}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function NoticeModal({ i, pay, onClose }: { i: BillingItem; pay: PaySettings; onClose: () => void }) {
  const t = useT();
  // VietQR: one picture per invoice. Otherwise the center's own QR, the same for every invoice.
  const qrSrc = i.qrUrl ?? (pay.ownQr || null);
  const [copied, setCopied] = useState("");
  async function copyText() {
    try {
      await navigator.clipboard.writeText(i.message);
      setCopied(t("Đã copy tin nhắn ✓"));
    } catch {
      setCopied(t("Không copy được. Hãy chọn và copy thủ công."));
    }
  }
  async function copyImage() {
    if (!qrSrc) return;
    try {
      const blob = await (await fetch(qrSrc)).blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
      setCopied(t("Đã copy ảnh QR ✓ Dán vào Zalo."));
    } catch {
      setCopied(t("Trình duyệt không cho copy ảnh. Hãy bấm \"Tải ảnh QR\" hoặc nhấn giữ vào ảnh để lưu."));
    }
  }
  async function download() {
    if (!qrSrc) return;
    try {
      const blob = await (await fetch(qrSrc)).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `QR-${i.memo.replace(/ /g, "_")}.${blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png"}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      window.open(qrSrc, "_blank", "noopener");
    }
  }
  const phone = i.parentPhone.replace(/[^\d]/g, "");
  const [qrFailed, setQrFailed] = useState(false);
  return (
    <Modal title={t("Báo phí: {name}", { name: i.studentName })} onClose={onClose}>
      {qrSrc && qrFailed ? (
        <div className="mb-3"><Alert tone="amber">{t("Không tải được ảnh mã QR. Kiểm tra kết nối mạng rồi mở lại.")}</Alert></div>
      ) : qrSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qrSrc} alt={i.qrUrl ? `VietQR ${i.memo}` : t("Mã QR thanh toán của trường")} onError={() => setQrFailed(true)} className="mx-auto mb-3 w-64 max-w-full rounded-lg border border-slate-200" />
      ) : pay.ownQr || pay.instructions ? null : (
        <div className="mb-3"><Alert tone="amber">{t("Chưa cấu hình ngân hàng trong Cài đặt nên chưa có mã QR.")}</Alert></div>
      )}
      {!i.qrUrl && pay.ownQr && <p className="mb-2 text-xs text-slate-500">{t("Mã QR riêng của trường không điền sẵn số tiền. Phụ huynh nhập số tiền {v} khi thanh toán.", { v: formatMoney(i.total_amount, pay.currency) })}</p>}
      <p className="mb-1 text-xs text-slate-500">{t("Nội dung chuyển khoản:")} <strong className="text-slate-800">{i.memo}</strong></p>
      <textarea readOnly value={i.message} rows={8} className="field mb-3 text-sm" onFocus={(e) => e.currentTarget.select()} />
      {copied && <div className="mb-3"><Alert tone="green">{copied}</Alert></div>}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={copyText}>{t("Copy tin nhắn")}</Button>
        <Button variant="secondary" onClick={copyImage} disabled={!qrSrc}>{t("Copy ảnh QR")}</Button>
        <Button variant="secondary" onClick={download} disabled={!qrSrc}>{t("Tải ảnh QR")}</Button>
        {phone && pay.country === "VN" ? <a href={`https://zalo.me/${phone}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center rounded-lg border border-sky-300 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-700">{t("Mở Zalo phụ huynh")}</a> : <span />}
      </div>
    </Modal>
  );
}

function EditModal({ i, pay, onClose }: { i: BillingItem; pay: PaySettings; onClose: () => void }) {
  const t = useT();
  const unit = currencyLabel(pay.currency);
  const router = useRouter();
  const [state, action, pending] = useActionState(async (prev: unknown, form: FormData) => {
    const res = await editInvoiceAction(i.id, prev, form);
    if (res.ok) {
      router.refresh();
      onClose();
    }
    return res;
  }, null);
  const fe = state && !state.ok ? state.fields : undefined;
  return (
    <Modal title={t("Sửa hóa đơn: {name}", { name: i.studentName })} onClose={onClose}>
      <form action={action} className="space-y-3">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Học phí ({c})", { c: unit })} name="tuition_fee" error={fe?.tuition_fee}><input id="tuition_fee" name="tuition_fee" inputMode="numeric" defaultValue={i.tuition_fee} className="field" required /></Field>
          <Field label={t("Số ngày ăn")} name="meal_days_standard" error={fe?.meal_days_standard}><input id="meal_days_standard" name="meal_days_standard" type="number" min={0} max={31} defaultValue={i.meal_days_standard} className="field" required /></Field>
          <Field label={t("Ngày nghỉ có phép tháng trước")} name="prev_month_excused_days" error={fe?.prev_month_excused_days}><input id="prev_month_excused_days" name="prev_month_excused_days" type="number" min={0} max={31} defaultValue={i.prev_month_excused_days} className="field" required /></Field>
          <Field label={t("Phụ phí ({c})", { c: unit })} name="other_fee" error={fe?.other_fee}><input id="other_fee" name="other_fee" inputMode="numeric" defaultValue={i.other_fee} className="field" /></Field>
        </div>
        <Field label={t("Ghi chú phụ phí")} name="other_fee_note"><input id="other_fee_note" name="other_fee_note" defaultValue={i.other_fee_note} className="field" maxLength={200} placeholder={t("Ví dụ: Đồng phục, học năng khiếu")} /></Field>
        <Field label={t("Lý do điều chỉnh (lưu vào nhật ký)")} name="reason"><input id="reason" name="reason" className="field" maxLength={500} /></Field>
        <p className="text-xs text-slate-500">{t("Tiền ăn/ngày: {v}. Tổng sẽ được tính lại tự động.", { v: formatMoney(i.meal_fee_per_day, pay.currency) })}</p>
        {i.lines.length > 0 && <p className="text-xs text-slate-500">{t("Học phí khóa học {v} vẫn nằm trong tổng. Muốn giảm, hãy nhập phụ phí âm.", { v: formatMoney(coursesTotal(i), pay.currency) })}</p>}
        <Button disabled={pending} className="w-full">{pending ? t("Đang lưu…") : t("Lưu")}</Button>
      </form>
    </Modal>
  );
}
