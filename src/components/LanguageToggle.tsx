import { Languages } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** EN/AR toggle shown in the app header. Also drives <html dir> via the provider. */
export function LanguageToggle({ className }: { className?: string }) {
  const { lang, setLang } = useLanguage();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "ar" : "en")}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted",
        className,
      )}
      title={lang === "en" ? "العربية" : "English"}
      aria-label={lang === "en" ? "Switch to Arabic" : "Switch to English"}
      data-testid="lang-toggle"
    >
      <Languages className="size-3.5" />
      {lang === "en" ? "العربية" : "English"}
    </button>
  );
}
