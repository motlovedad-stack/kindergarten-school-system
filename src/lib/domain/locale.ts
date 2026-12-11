/**
 * Country, time zone and currency for each center. Vietnam stays the default, so a center that
 * never opens these settings keeps Vietnam time, đồng and VietQR exactly as before.
 */

export const DEFAULT_COUNTRY = "VN";
export const DEFAULT_TIME_ZONE = "Asia/Ho_Chi_Minh";
export const DEFAULT_CURRENCY = "VND";

export interface CurrencyInfo {
  /** Digits after the decimal point that people actually use for this currency. */
  decimals: number;
}

export const CURRENCIES: Record<string, CurrencyInfo> = {
  VND: { decimals: 0 },
  PHP: { decimals: 2 },
  KHR: { decimals: 0 },
  USD: { decimals: 2 },
  MYR: { decimals: 2 },
  THB: { decimals: 2 },
  IDR: { decimals: 0 },
  SGD: { decimals: 2 },
  LAK: { decimals: 0 },
  MMK: { decimals: 0 },
};

export type CurrencyCode = keyof typeof CURRENCIES;

export interface CountryInfo {
  /** English name; also the label in the settings picker. */
  name: string;
  timeZone: string;
  currency: string;
  /** VietQR only works with Vietnamese banks. */
  vietQr: boolean;
}

export const COUNTRIES: Record<string, CountryInfo> = {
  VN: { name: "Vietnam", timeZone: "Asia/Ho_Chi_Minh", currency: "VND", vietQr: true },
  PH: { name: "Philippines", timeZone: "Asia/Manila", currency: "PHP", vietQr: false },
  KH: { name: "Cambodia", timeZone: "Asia/Phnom_Penh", currency: "USD", vietQr: false },
  MY: { name: "Malaysia", timeZone: "Asia/Kuala_Lumpur", currency: "MYR", vietQr: false },
  TH: { name: "Thailand", timeZone: "Asia/Bangkok", currency: "THB", vietQr: false },
  ID: { name: "Indonesia", timeZone: "Asia/Jakarta", currency: "IDR", vietQr: false },
  SG: { name: "Singapore", timeZone: "Asia/Singapore", currency: "SGD", vietQr: false },
  LA: { name: "Laos", timeZone: "Asia/Vientiane", currency: "LAK", vietQr: false },
  MM: { name: "Myanmar", timeZone: "Asia/Yangon", currency: "MMK", vietQr: false },
};

/** Is this an IANA time zone that this server's Intl knows (e.g. "Asia/Manila")? */
export function isValidTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isKnownCurrency(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, code);
}

export function currencyDecimals(currency: string): number {
  return CURRENCIES[currency]?.decimals ?? 2;
}

/** Rounds to the smallest unit people use for the currency (whole đồng, centavos, sen…). */
export function roundMoney(amount: number, currency: string = DEFAULT_CURRENCY): number {
  const f = 10 ** currencyDecimals(currency);
  return Math.round(amount * f) / f;
}

/**
 * Money for screens. VND keeps the app's long-standing "3.500.000 đ"; other currencies use the
 * international form ("₱3,500.00", "RM 3,500.00", "$120.00").
 */
export function formatMoney(amount: number, currency: string = DEFAULT_CURRENCY): string {
  const n = Number.isFinite(amount) ? amount : 0;
  if (currency === "VND") return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + " đ";
  const d = currencyDecimals(currency);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
  } catch {
    return `${new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n)} ${currency}`;
  }
}

/** A plain number for input boxes and parent messages: "3.500.000" for VND, "3,500" or "3,500.50" otherwise. */
export function formatAmount(amount: number, currency: string = DEFAULT_CURRENCY): string {
  const n = Number.isFinite(amount) ? amount : 0;
  if (currency === "VND") return new Intl.NumberFormat("vi-VN").format(Math.round(n));
  const d = currencyDecimals(currency);
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d }).format(n);
}

/** What screens need to show a center's dates and money. Safe for any signed-in person to see. */
export interface SchoolLocale {
  country: string;
  timeZone: string;
  currency: string;
}

export const DEFAULT_LOCALE: SchoolLocale = { country: DEFAULT_COUNTRY, timeZone: DEFAULT_TIME_ZONE, currency: DEFAULT_CURRENCY };

/** Longest data:image URL we keep for a center's own QR picture. Fits a Google Sheets cell (50,000 characters). */
export const MAX_QR_IMAGE_CHARS = 45_000;

/** Short unit for form labels: "đ" for đồng, otherwise the code ("PHP", "MYR"). */
export function currencyLabel(currency: string = DEFAULT_CURRENCY): string {
  return currency === "VND" ? "đ" : currency;
}

/** A whole-number amount for an input box: "3.500.000" for VND, "3,500" otherwise. Empty for 0 or none. */
export function amountForInput(amount: number | null | undefined, currency: string = DEFAULT_CURRENCY): string {
  if (!amount) return "";
  return currency === "VND" ? Math.round(amount).toLocaleString("vi-VN") : Math.round(amount).toLocaleString("en-US");
}
