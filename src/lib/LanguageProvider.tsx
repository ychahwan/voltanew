import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { DirectionProvider } from "@radix-ui/react-direction";
import { LanguageContext, translate, type Lang } from "./i18n";

const STORAGE_KEY = "Volta.lang";

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window === "undefined") return "en";
    return (localStorage.getItem(STORAGE_KEY) as Lang) || "en";
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    localStorage.setItem(STORAGE_KEY, lang);
  }, [lang]);

  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) =>
      translate(lang, key, vars),
    [lang],
  );

  const value = useMemo(
    () => ({
      lang,
      setLang,
      t,
      dir: (lang === "ar" ? "rtl" : "ltr") as "ltr" | "rtl",
    }),
    [lang, setLang, t],
  );

  // DirectionProvider teaches every Radix primitive (Tabs, Select, Dialog,
  // Popover…) the current direction — they default to `dir="ltr"` regardless
  // of the html attribute, which otherwise pins composed UI LTR in Arabic.
  return (
    <DirectionProvider dir={lang === "ar" ? "rtl" : "ltr"}>
      <LanguageContext.Provider value={value}>
        {children}
      </LanguageContext.Provider>
    </DirectionProvider>
  );
}
