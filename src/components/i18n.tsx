"use client";

import { createContext, useContext, useMemo, useTransition } from "react";
import { makeT, type Lang } from "@/lib/i18n/core";
import { setLanguageAction } from "@/app/actions/language";
import { cx } from "./ui";

const LangContext = createContext<Lang>("en");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function useLang(): Lang {
  return useContext(LangContext);
}

export function useT() {
  const lang = useLang();
  return useMemo(() => makeT(lang), [lang]);
}

export function LanguageSwitch({ className = "" }: { className?: string }) {
  const lang = useLang();
  const [pending, start] = useTransition();
  const opt = (l: Lang, label: string) => (
    <button
      type="button"
      disabled={pending}
      aria-pressed={lang === l}
      onClick={() => lang !== l && start(() => setLanguageAction(l))}
      className={cx("rounded-md px-2.5 py-1 text-xs font-semibold transition", lang === l ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Language / Ngôn ngữ" className={cx("inline-flex rounded-lg bg-slate-100 p-0.5", className)}>
      {opt("en", "EN")}
      {opt("vi", "VI")}
    </div>
  );
}
