import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface CursorNextButtonProps {
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
}

/** Consistent forward control for cursor-backed grids and lists. */
export function CursorNextButton({
  onClick,
  loading = false,
  disabled = false,
  className,
  size = "default",
}: CursorNextButtonProps) {
  const { t } = useLanguage();
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      className={cn("gap-1.5", className)}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading}
    >
      {loading ? t("Loading…") : t("Next")}
      {!loading && (
        <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
      )}
    </Button>
  );
}

export function CursorPaginationSummary({
  recordCount,
  pageSize,
  hasMore,
  label,
}: {
  recordCount: number;
  pageSize: number;
  hasMore: boolean;
  label?: string;
}) {
  const { t } = useLanguage();
  const pages = Math.ceil(recordCount / pageSize);
  return (
    <span
      className="text-xs text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {hasMore
        ? t("{label}: {count} loaded · at least {pages} pages", {
            label: label ?? t("Records"),
            count: recordCount,
            pages,
          })
        : t("{label}: {count} total · {pages} pages", {
            label: label ?? t("Records"),
            count: recordCount,
            pages,
          })}
    </span>
  );
}
