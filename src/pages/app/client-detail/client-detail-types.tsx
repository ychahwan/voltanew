import type { FunctionReturnType } from "convex/server";
import { CheckCircle2, Clock } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useLanguage } from "@/lib/i18n";

export type Detail = NonNullable<FunctionReturnType<typeof api.clients.detail>>;
export type ReadingRow = FunctionReturnType<typeof api.clients.readingsPage>["page"][number];
export type CableRow = Detail["cables"][number];
export type SwitchRow = Detail["switches"][number];
export type PaymentRow = FunctionReturnType<typeof api.clients.paymentHistoryPage>["page"][number];

export type BillWithState = FunctionReturnType<typeof api.bills.listForClientWithStatePage>["page"][number];

export function PayStateBadge({ b }: { b: BillWithState }) {
  const { t } = useLanguage();
  if (!b.paymentSummaryAvailable) {
    return <span className="text-xs text-muted-foreground">{t("Unavailable")}</span>;
  }
  if (b.status === "paid" && b.dueAmount === 0)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
        <CheckCircle2 className="size-3" /> {t("Paid")}
      </span>
    );
  if ((b.paidAmount ?? 0) > 0)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-950 dark:text-sky-300">
        {t("Partial")}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
      <Clock className="size-3" /> {t("Unpaid")}
    </span>
  );
}
