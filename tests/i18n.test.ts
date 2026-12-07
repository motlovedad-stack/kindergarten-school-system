import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { translate, DEFAULT_LANG } from "@/lib/i18n/core";
import { EN } from "@/lib/i18n/en";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("i18n", () => {
  it("defaults to English", () => {
    expect(DEFAULT_LANG).toBe("en");
    expect(translate("en", "Lưu điểm danh")).toBe("Save attendance");
    expect(translate("vi", "Lưu điểm danh")).toBe("Lưu điểm danh");
  });

  it("fills parameters in both languages", () => {
    expect(translate("en", "{n} bé chưa đóng", { n: 3 })).toBe("3 unpaid");
    expect(translate("vi", "{n} bé chưa đóng", { n: 3 })).toBe("3 bé chưa đóng");
  });

  it("translates dynamic service messages", () => {
    expect(translate("en", "Không tìm thấy Học sinh")).toBe("Student not found");
    expect(translate("en", "Cách trường 350 m (cho phép 200 m)")).toBe("350 m from school (allowed 200 m)");
    expect(translate("en", "Giáo viên chỉ sửa điểm danh trong 7 ngày gần nhất. Vui lòng liên hệ quản trị viên.")).toContain("last 7 days");
  });

  it("has an English text for every t(\"…\") in the app", () => {
    const missing = new Set<string>();
    for (const f of files(join(import.meta.dirname, "../src"))) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(?<![\w.])t\(("(?:[^"\\]|\\.)*")/g)) {
        const key = JSON.parse(m[1]) as string;
        if (!(key in EN)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it("has an English text for every Vietnamese message from services, actions and validation", () => {
    const dirs = ["../src/lib/services", "../src/lib/validation", "../src/app/actions", "../src/lib/errors.ts", "../src/lib/session.ts", "../src/lib/domain/geo.ts", "../src/lib/domain/permissions.ts"];
    const missing: string[] = [];
    for (const d of dirs) {
      const p = join(import.meta.dirname, d);
      for (const f of statSync(p).isDirectory() ? files(p) : [p]) {
        for (const m of readFileSync(f, "utf8").matchAll(/"((?:[^"\\\n]|\\.)*[À-ỹĐđ](?:[^"\\\n]|\\.)*)"/g)) {
          const key = JSON.parse(`"${m[1]}"`) as string;
          if (translate("en", key) === key) missing.push(`${f}: ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
