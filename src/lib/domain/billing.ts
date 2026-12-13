import type { Invoice, SchoolClass, SchoolSettings, Student, StudentAttendance } from "./types";
import type { InvoiceLine } from "./courses";

/** A course line as the parent message lists it. */
type MessageLine = Pick<InvoiceLine, "description" | "quantity" | "unit_price" | "amount" | "sessions">;

/** A course-only invoice (no kindergarten class) lists only its course lines and any other fee. */
const courseOnly = (i: Invoice, lines: MessageLine[]) => lines.length > 0 && !i.class_id;
import { formatMoney } from "./locale";

/** "2026-12" -> "2026-11" */
export function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return d.toISOString().slice(0, 7);
}

export function isMonth(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** When duplicate rows exist for one (student, date), the most recently updated wins. */
export function latestPerStudentDate(rows: StudentAttendance[]): Map<string, StudentAttendance> {
  const map = new Map<string, StudentAttendance>();
  for (const r of rows) {
    // A mark for one lesson of a course class is not a whole-day mark: it never counts for meals or the daily sheet.
    if (r.session_id) continue;
    const k = `${r.student_id}|${r.date}`;
    const cur = map.get(k);
    if (!cur || r.updated_at > cur.updated_at) map.set(k, r);
  }
  return map;
}

/** Number of excused absences per student in a month (YYYY-MM). Unexcused absences are never deducted. */
export function excusedDaysByStudent(rows: StudentAttendance[], month: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of latestPerStudentDate(rows.filter((x) => x.date.startsWith(`${month}-`))).values()) {
    if (r.status === "excused_absent") out.set(r.student_id, (out.get(r.student_id) ?? 0) + 1);
  }
  return out;
}

export function computeTotals(i: Pick<Invoice, "tuition_fee" | "meal_days_standard" | "meal_fee_per_day" | "prev_month_excused_days" | "other_fee">) {
  const meal_fee_total = i.meal_days_standard * i.meal_fee_per_day;
  const meal_deduction_amount = i.prev_month_excused_days * i.meal_fee_per_day;
  const total_amount = i.tuition_fee + meal_fee_total - meal_deduction_amount + i.other_fee;
  return { meal_fee_total, meal_deduction_amount, total_amount };
}

export function buildInvoice(args: {
  id: string;
  student: Student;
  cls: SchoolClass;
  month: string;
  settings: SchoolSettings;
  excusedDays: number;
  now: string;
}): Invoice {
  const { student, cls, settings } = args;
  const base = {
    tuition_fee: student.custom_tuition_fee ?? cls.default_tuition_fee,
    meal_days_standard: settings.default_meal_days_per_month,
    meal_fee_per_day: cls.default_meal_fee_per_day,
    prev_month_excused_days: args.excusedDays,
    other_fee: 0,
  };
  return {
    id: args.id,
    student_id: student.student_id,
    class_id: cls.class_id,
    billing_month: args.month,
    ...base,
    ...computeTotals(base),
    other_fee_note: "",
    status: "unpaid",
    paid_at: "",
    created_at: args.now,
    updated_at: args.now,
  };
}

/** Removes Vietnamese diacritics and anything banks may reject in a transfer memo. */
export function toTransferText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Transfer memo "HP T12 TEN BE LOP". VietQR puts it in the EMVCo purpose field, which banks cap at 25 characters,
 * so long names are shortened word by word (family name first) to keep the month, given name and class.
 */
export function transferMemo(month: string, studentName: string, className: string, max = 25): string {
  const m = `HP T${Number(month.slice(5, 7))}`;
  const nameWords = toTransferText(studentName).split(" ").filter(Boolean);
  // "Chồi (Rainbows)" → "CHOI": parenthesised nicknames would only eat the 25-character budget.
  const cls = toTransferText(className.replace(/\(.*?\)/g, "")).replace(/ /g, "");
  let words = [...nameWords];
  let memo = [m, ...words, cls].join(" ");
  while (memo.length > max && words.length > 1) {
    words = words.slice(1);
    memo = [m, ...words, cls].join(" ");
  }
  if (memo.length > max) memo = memo.slice(0, max).trim();
  return memo;
}

export function vietQrUrl(settings: Pick<SchoolSettings, "bank_bin" | "bank_account_no" | "bank_account_name">, amount: number, memo: string): string | null {
  if (!settings.bank_bin || !settings.bank_account_no) return null;
  const q = new URLSearchParams({ amount: String(Math.max(0, Math.round(amount))), addInfo: memo, accountName: settings.bank_account_name });
  return `https://img.vietqr.io/image/${encodeURIComponent(settings.bank_bin)}-${encodeURIComponent(settings.bank_account_no)}-compact2.png?${q.toString()}`;
}

/** 3500000 -> "3.500.000" */
export function vnNumber(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n));
}

function vnLine(l: MessageLine): string {
  const detail =
    l.sessions > 0 && l.amount === 0 ? ` (tặng ${l.sessions} buổi học bù)`
    : l.sessions > 0 ? ` (gói ${l.sessions} buổi)`
    : l.quantity !== 1 ? ` (${l.quantity} buổi × ${vnNumber(l.unit_price)}đ)`
    : "";
  return `- ${l.description}: ${vnNumber(l.amount)}đ${detail}`;
}

function enLine(l: MessageLine, m: (n: number) => string): string {
  const detail =
    l.sessions > 0 && l.amount === 0 ? ` (${l.sessions} free make-up ${l.sessions === 1 ? "lesson" : "lessons"})`
    : l.sessions > 0 ? ` (package of ${l.sessions} lessons)`
    : l.quantity !== 1 ? ` (${l.quantity} lessons × ${m(l.unit_price)})`
    : "";
  return `- ${l.description}: ${m(l.amount)}${detail}`;
}

export function zaloMessage(i: Invoice, studentName: string, className: string, instructions = "", lines: MessageLine[] = []): string {
  const mm = `${i.billing_month.slice(5, 7)}/${i.billing_month.slice(0, 4)}`;
  const only = courseOnly(i, lines);
  return [
    `Thông báo học phí tháng ${mm} - Bé ${studentName} (Lớp ${className}):`,
    ...(only ? [] : [
      `- Học phí: ${vnNumber(i.tuition_fee)}đ`,
      `- Tiền ăn (${i.meal_days_standard} ngày): ${vnNumber(i.meal_fee_total)}đ`,
      `- Trừ tiền ăn nghỉ có phép tháng trước (${i.prev_month_excused_days} ngày): -${vnNumber(i.meal_deduction_amount)}đ`,
    ]),
    ...lines.map(vnLine),
    ...(only && !i.other_fee ? [] : [`- Phụ phí: ${vnNumber(i.other_fee)}đ${i.other_fee_note ? ` (${i.other_fee_note})` : ""}`]),
    `=> TỔNG CỘNG: ${vnNumber(i.total_amount)}đ`,
    ...(instructions.trim() ? [instructions.trim()] : []),
    `Phụ huynh vui lòng chuyển khoản theo mã QR đính kèm. Xin cảm ơn!`,
  ].join("\n");
}

/** The same fee notice in English, for centers outside Vietnam, with money in the center's currency. */
export function englishFeeMessage(i: Invoice, studentName: string, className: string, currency: string, instructions = "", hasQr = true, lines: MessageLine[] = []): string {
  const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${i.billing_month}-01T00:00:00Z`));
  const m = (n: number) => formatMoney(n, currency);
  const only = courseOnly(i, lines);
  return [
    `Fee notice for ${month} - ${studentName} (${className}):`,
    ...(only ? [] : [
      `- Tuition: ${m(i.tuition_fee)}`,
      `- Meals (${i.meal_days_standard} days): ${m(i.meal_fee_total)}`,
      `- Less meals for excused absences last month (${i.prev_month_excused_days} days): -${m(i.meal_deduction_amount)}`,
    ]),
    ...lines.map((l) => enLine(l, m)),
    ...(only && !i.other_fee ? [] : [`- Other fees: ${m(i.other_fee)}${i.other_fee_note ? ` (${i.other_fee_note})` : ""}`]),
    `=> TOTAL: ${m(i.total_amount)}`,
    ...(instructions.trim() ? [instructions.trim()] : []),
    hasQr ? "Please pay using the attached QR code. Thank you!" : "Thank you!",
  ].join("\n");
}

/** The fee notice to send parents: Vietnamese for centers in Vietnam, English elsewhere. */
export function parentMessage(
  i: Invoice,
  studentName: string,
  className: string,
  settings: Pick<SchoolSettings, "country" | "currency" | "payment_instructions">,
  hasQr = true,
  lines: MessageLine[] = [],
): string {
  if (settings.country === "VN" && settings.currency === "VND") return zaloMessage(i, studentName, className, settings.payment_instructions, lines);
  return englishFeeMessage(i, studentName, className, settings.currency, settings.payment_instructions, hasQr, lines);
}

/**
 * The QR picture for an invoice. VietQR builds one per invoice with the amount and memo filled in.
 * A center's own QR (GCash, QR Ph, DuitNow, KHQR…) is one fixed picture: parents type the amount.
 */
export function paymentQr(
  settings: Pick<SchoolSettings, "payment_method" | "payment_qr_image" | "bank_bin" | "bank_account_no" | "bank_account_name">,
  amount: number,
  memo: string,
): { kind: "vietqr"; url: string } | { kind: "own"; url: string } | null {
  if (settings.payment_method === "own_qr") return settings.payment_qr_image ? { kind: "own", url: settings.payment_qr_image } : null;
  const url = vietQrUrl(settings, amount, memo);
  return url ? { kind: "vietqr", url } : null;
}

/** Is there a way to show parents a QR (VietQR with a bank account, or the center's own picture)? */
export function paymentConfigured(settings: Pick<SchoolSettings, "payment_method" | "payment_qr_image" | "payment_instructions" | "bank_bin" | "bank_account_no">): boolean {
  if (settings.payment_method === "own_qr") return !!(settings.payment_qr_image || settings.payment_instructions.trim());
  return !!(settings.bank_bin && settings.bank_account_no);
}
