import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DICT } from "./dict";
import type { Lang, TFn } from "./types";

const LANG_KEY = "wethaq.lang"; // same key the other pages use

function initialLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === "en" || v === "ar") return v;
  } catch {
    /* storage unavailable */
  }
  return "ar";
}

interface I18nValue {
  lang: Lang;
  t: TFn;
  toggleLang: () => void;
}

const I18nContext = createContext<I18nValue | null>(null);

function translate(lang: Lang, key: string, vars?: Parameters<TFn>[1]): string {
  const s = DICT[lang][key] ?? DICT.ar[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] !== undefined ? String(vars[k]) : "{" + k + "}")) : s;
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "ar" ? "rtl" : "ltr";
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* storage unavailable */
    }
  }, [lang]);

  const t = useCallback<TFn>((key, vars) => translate(lang, key, vars), [lang]);

  const toggleLang = useCallback(() => setLang((l) => (l === "ar" ? "en" : "ar")), []);
  const value = useMemo(() => ({ lang, t, toggleLang }), [lang, t, toggleLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** A part of the page in a language of its own: an answer is in the language of its question. It does not change the page's language. */
export function LangScope({ lang, children }: { lang: Lang; children: ReactNode }) {
  const { toggleLang } = useI18n();
  const value = useMemo<I18nValue>(() => ({ lang, t: (key, vars) => translate(lang, key, vars), toggleLang }), [lang, toggleLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside LangProvider");
  return ctx;
}
