import type { Invoice, SchoolClass, SchoolSettings, Student, StudentAttendance } from "./types";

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

export function zaloMessage(i: Invoice, studentName: string, className: string): string {
  const mm = `${i.billing_month.slice(5, 7)}/${i.billing_month.slice(0, 4)}`;
  return [
    `Thông báo học phí tháng ${mm} - Bé ${studentName} (Lớp ${className}):`,
    `- Học phí: ${vnNumber(i.tuition_fee)}đ`,
    `- Tiền ăn (${i.meal_days_standard} ngày): ${vnNumber(i.meal_fee_total)}đ`,
    `- Trừ tiền ăn nghỉ có phép tháng trước (${i.prev_month_excused_days} ngày): -${vnNumber(i.meal_deduction_amount)}đ`,
    `- Phụ phí: ${vnNumber(i.other_fee)}đ${i.other_fee_note ? ` (${i.other_fee_note})` : ""}`,
    `=> TỔNG CỘNG: ${vnNumber(i.total_amount)}đ`,
    `Phụ huynh vui lòng chuyển khoản theo mã QR đính kèm. Xin cảm ơn!`,
  ].join("\n");
}
