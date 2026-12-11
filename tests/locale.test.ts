import { describe, expect, it } from "vitest";
import { amountForInput, currencyDecimals, formatMoney, isKnownCurrency, isValidTimeZone, MAX_QR_IMAGE_CHARS } from "@/lib/domain/locale";
import { schoolDate, schoolLocalToUtcIso, schoolTime, zoneOffsetMinutes } from "@/lib/domain/time";
import { parentMessage, paymentConfigured, paymentQr, vietQrUrl } from "@/lib/domain/billing";
import { DEFAULT_SETTINGS } from "@/lib/domain/types";
import { settingsSchema } from "@/lib/validation/schemas";
import { settingsService } from "@/lib/services/settings-service";
import { addStaff, makeRepos } from "./helpers";

const invoice = {
  billing_month: "2026-12", tuition_fee: 3500, meal_days_standard: 22, meal_fee_total: 770, prev_month_excused_days: 3,
  meal_deduction_amount: 105, other_fee: 0, other_fee_note: "", total_amount: 4165,
} as never;

describe("school time zones", () => {
  it("keeps Vietnam as before", () => {
    expect(schoolLocalToUtcIso("2026-12-07", "07:30")).toBe("2026-12-07T00:30:00.000Z");
    expect(zoneOffsetMinutes(Date.UTC(2026, 11, 7), "Asia/Ho_Chi_Minh")).toBe(420);
  });
  it("converts times for centers in UTC+8", () => {
    expect(schoolLocalToUtcIso("2026-12-07", "07:30", "Asia/Manila")).toBe("2026-12-06T23:30:00.000Z");
    expect(schoolLocalToUtcIso("2026-12-07", "07:30", "Asia/Kuala_Lumpur")).toBe("2026-12-06T23:30:00.000Z");
    expect(zoneOffsetMinutes(Date.UTC(2026, 11, 7), "Asia/Manila")).toBe(480);
  });
  it("puts a late-evening UTC moment on the next day in Manila", () => {
    const t = new Date("2026-12-06T16:30:00Z");
    expect(schoolDate(t, "Asia/Ho_Chi_Minh")).toBe("2026-12-06");
    expect(schoolDate(t, "Asia/Manila")).toBe("2026-12-07");
    expect(schoolTime(t, "Asia/Manila")).toBe("00:30");
  });
  it("handles daylight saving and rejects impossible dates", () => {
    expect(schoolLocalToUtcIso("2026-07-01", "09:00", "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
    expect(schoolLocalToUtcIso("2026-01-15", "09:00", "Europe/London")).toBe("2026-01-15T09:00:00.000Z");
    expect(() => schoolLocalToUtcIso("2026-02-30", "09:00", "Asia/Manila")).toThrow();
    expect(isValidTimeZone("Asia/Manila")).toBe(true);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
  });
});

describe("money", () => {
  it("formats đồng the same way as before", () => {
    expect(formatMoney(3500000, "VND")).toBe("3.500.000 đ");
  });
  it("formats other currencies with their symbol and decimals", () => {
    expect(formatMoney(3500, "PHP")).toBe("₱3,500.00");
    expect(formatMoney(120, "USD")).toBe("$120.00");
    expect(currencyDecimals("KHR")).toBe(0);
    expect(isKnownCurrency("MYR")).toBe(true);
    expect(isKnownCurrency("XYZ")).toBe(false);
  });
  it("prefills money inputs with the center's separators", () => {
    expect(amountForInput(3500000, "VND")).toBe("3.500.000");
    expect(amountForInput(3500, "PHP")).toBe("3,500");
    expect(amountForInput(0, "PHP")).toBe("");
  });
});

describe("fee notice and QR", () => {
  const vn = { ...DEFAULT_SETTINGS, bank_bin: "970436", bank_account_no: "0123456789", bank_account_name: "TRUONG MAM NON" };
  const ph = { ...DEFAULT_SETTINGS, country: "PH", time_zone: "Asia/Manila", currency: "PHP", payment_method: "own_qr" as const, payment_qr_image: "data:image/png;base64,AAAA", payment_instructions: "GCash 0917 000 0000" };

  it("keeps the Vietnamese notice for centers in Vietnam", () => {
    const msg = parentMessage(invoice, "An", "Mầm", vn);
    expect(msg).toContain("Thông báo học phí tháng 12/2026");
    expect(msg).toContain("Phụ huynh vui lòng chuyển khoản theo mã QR đính kèm");
  });
  it("writes an English notice in the center's currency elsewhere", () => {
    const msg = parentMessage(invoice, "Ana", "Kinder", ph);
    expect(msg).toContain("Fee notice for December 2026 - Ana (Kinder):");
    expect(msg).toContain("- Tuition: ₱3,500.00");
    expect(msg).toContain("=> TOTAL: ₱4,165.00");
    expect(msg).toContain("GCash 0917 000 0000");
  });
  it("uses VietQR per invoice, or the center's own picture", () => {
    expect(paymentQr(vn, 4165000, "HP T12")).toEqual({ kind: "vietqr", url: vietQrUrl(vn, 4165000, "HP T12") });
    expect(paymentQr(ph, 4165, "x")).toEqual({ kind: "own", url: "data:image/png;base64,AAAA" });
    expect(paymentQr({ ...ph, payment_qr_image: "" }, 1, "x")).toBeNull();
    expect(paymentConfigured(vn)).toBe(true);
    expect(paymentConfigured(ph)).toBe(true);
    expect(paymentConfigured(DEFAULT_SETTINGS)).toBe(false);
  });
});

describe("country settings", () => {
  const base = {
    school_name: "Center", school_latitude: "", school_longitude: "", attendance_radius_m: 150, gps_accuracy_threshold_m: 50,
    max_position_age_s: 120, auto_approve_verified: "true", work_start_time: "", late_grace_minutes: 5, default_meal_days_per_month: 22,
  };
  it("defaults older forms to Vietnam", () => {
    const r = settingsSchema.parse(base);
    expect(r).toMatchObject({ country: "VN", time_zone: "Asia/Ho_Chi_Minh", currency: "VND", payment_method: "vietqr", payment_qr_image: "" });
  });
  it("accepts a Philippine center and rejects bad values", () => {
    expect(settingsSchema.parse({ ...base, country: "PH", time_zone: "Asia/Manila", currency: "php" }).currency).toBe("PHP");
    expect(settingsSchema.safeParse({ ...base, time_zone: "Mars/Base" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...base, country: "ZZ" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...base, payment_qr_image: "https://example.com/qr.png" }).success).toBe(false);
    const big = "data:image/png;base64," + "A".repeat(MAX_QR_IMAGE_CHARS);
    expect(settingsSchema.safeParse({ ...base, payment_qr_image: big }).success).toBe(false);
  });
  it("saves and reads back the center's locale, with defaults for older centers", async () => {
    const repos = makeRepos();
    expect(await settingsService(repos).locale()).toEqual({ country: "VN", timeZone: "Asia/Ho_Chi_Minh", currency: "VND" });
    await repos.settings.save({ ...DEFAULT_SETTINGS, country: "PH", time_zone: "Asia/Manila", currency: "PHP", payment_method: "own_qr", payment_qr_image: "data:image/png;base64,AAAA" });
    const s = await repos.settings.get();
    expect(s).toMatchObject({ country: "PH", time_zone: "Asia/Manila", currency: "PHP", payment_method: "own_qr", payment_qr_image: "data:image/png;base64,AAAA" });
    expect(await settingsService(repos).locale()).toEqual({ country: "PH", timeZone: "Asia/Manila", currency: "PHP" });
  });
});

describe("saving settings", () => {
  it("keeps a center's country when a save leaves those fields out", async () => {
    const repos = makeRepos();
    const admin = await addStaff(repos, "admin");
    const svc = settingsService(repos);
    await svc.update(admin, { ...DEFAULT_SETTINGS, country: "PH", time_zone: "Asia/Manila", currency: "PHP" }, "");
    const partial: Record<string, unknown> = { ...DEFAULT_SETTINGS, school_name: "Renamed" };
    for (const k of ["country", "time_zone", "currency"]) delete partial[k];
    await svc.update(admin, partial, "");
    expect(await svc.locale()).toEqual({ country: "PH", timeZone: "Asia/Manila", currency: "PHP" });
    expect((await svc.get(admin)).school_name).toBe("Renamed");
  });
});
