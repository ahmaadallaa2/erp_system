import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppLang = "ar" | "en";

export function applyDocumentLang(lang: AppLang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
}

function readInitialPersistedLang(): AppLang {
  if (typeof window === "undefined") return "ar";
  try {
    const raw = window.localStorage.getItem("wethaq-lang");
    if (!raw) return "ar";
    const parsed = JSON.parse(raw) as { state?: { lang?: string } };
    return parsed?.state?.lang === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

type LanguageState = {
  lang: AppLang;
  setLang: (lang: AppLang) => void;
  toggleLang: () => void;
};

const initialLang = readInitialPersistedLang();
applyDocumentLang(initialLang);

export const useLanguageStore = create<LanguageState>()(
  persist(
    (set, get) => ({
      lang: initialLang,
      setLang: (lang) => {
        applyDocumentLang(lang);
        set({ lang });
      },
      toggleLang: () => {
        const next: AppLang = get().lang === "ar" ? "en" : "ar";
        applyDocumentLang(next);
        set({ lang: next });
      },
    }),
    {
      name: "wethaq-lang",
      onRehydrateStorage: () => (state) => {
        applyDocumentLang(state?.lang ?? initialLang);
      },
    }
  )
);

export function useLang() {
  const lang = useLanguageStore((s) => s.lang);
  const toggleLang = useLanguageStore((s) => s.toggleLang);
  const setLang = useLanguageStore((s) => s.setLang);

  useEffect(() => {
    applyDocumentLang(lang);
  }, [lang]);

  const isAr = lang === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  return { lang, isAr, t, toggleLang, setLang };
}
