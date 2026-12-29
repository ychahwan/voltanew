import { Badge } from "@/components/ui/badge";
import type { BillServiceType } from "@/lib/bill-math";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Shuffle, Tv, Zap } from "lucide-react";

const BILL_KIND_LABEL: Record<BillServiceType, string> = {
  internet: "Internet",
  tv: "Cable",
  electricity: "Electricity",
  mixed: "Mixed",
};

const BILL_KIND_BADGE: Record<BillServiceType, string> = {
  internet: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  tv: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  electricity:
    "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  mixed:
    "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
};

export function BillKindBadge({ kind }: { kind: BillServiceType }) {
  const { t } = useLanguage();
  const Icon = kind === "tv" ? Tv : kind === "electricity" ? Zap : Shuffle;
  return (
    <Badge
      variant="outline"
      title={t("{kind} bill", { kind: t(BILL_KIND_LABEL[kind]) })}
      className={cn("gap-1 border-0 font-normal", BILL_KIND_BADGE[kind])}
    >
      <Icon className="size-3" />
      {t(BILL_KIND_LABEL[kind])}
    </Badge>
  );
}
