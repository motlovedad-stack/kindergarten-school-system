import { EN, EN_PATTERNS } from "./en";

export const LANGS = ["en", "vi"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";
export const LANG_COOKIE = "lang";

export type Params = Record<string, string | number>;
export type T = (text: string, params?: Params) => string;

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as readonly string[]).includes(v);
}

function fill(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/**
 * The Vietnamese text in the code is the key. English comes from the dictionary;
 * dynamic messages (e.g. from services) fall back to regex patterns, then to the Vietnamese text.
 */
export function translate(lang: Lang, text: string, params?: Params): string {
  if (lang === "vi" || !text) return fill(text, params);
  const hit = EN[text];
  if (hit !== undefined) return fill(hit, params);
  if (!params) {
    for (const [re, rep] of EN_PATTERNS) if (re.test(text)) return text.replace(re, (...m: string[]) => rep(...m));
  }
  return fill(text, params);
}

export function makeT(lang: Lang): T {
  return (text, params) => translate(lang, text, params);
}

export const LOCALE: Record<Lang, string> = { en: "en-GB", vi: "vi-VN" };
