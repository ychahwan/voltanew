import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CalendarClock, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fmtMoney, formatDueDate, periodLabel } from "@/lib/format";
import { billServiceTypeFromLines } from "@/lib/bill-math";
import { isBillOverdueLike } from "@/lib/bill-status";
import { useLanguage } from "@/lib/i18n";
import { BillKindBadge } from "./bill-kind";

export type Bill = FunctionReturnType<typeof api.bills.list>["page"][number];

type Props = {
  detail: Bill | null;
  canOverride: boolean;
  deletingId: Id<"bills"> | null;
  clientName: (id: Id<"clients">) => string;
  onClose: () => void;
  onDelete: (bill: Bill) => void;
};

export function BillDetailDialog({
  detail,
  canOverride,
  deletingId,
  clientName,
  onClose,
  onDelete,
}: Props) {
  const { t } = useLanguage();

  return (
      <Dialog open={!!detail} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("Bill detail")}
              {detail?.number !== undefined && (
                <span className="ml-2 font-mono text-sm text-muted-foreground">
                  #{detail.number}
                </span>
              )}
            </DialogTitle>
            <DialogDescription>
              {detail &&
                `${periodLabel(detail.year, detail.month)} · ${clientName(detail.clientId)}`}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <BillKindBadge kind={billServiceTypeFromLines(detail.lines)} />
                {!detail.paymentSummaryAvailable && detail.status !== "void" ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Payment summary unavailable")}
                  </p>
                ) : (
                  detail.paidAmount !== undefined &&
                  detail.status !== "void" &&
                  (() => {
                    const paid = detail.paidAmount ?? 0;
                    const due =
                      detail.dueAmount ?? Math.max(0, detail.total - paid);
                    return (
                      <p className="text-xs text-muted-foreground">
                        {paid > 0 && (
                          <span className="text-emerald-600 dark:text-emerald-300">
                            {fmtMoney(paid, detail.currency)} {t("paid")}
                          </span>
                        )}
                        {paid > 0 && due > 0 && " · "}
                        {due > 0 && (
                          <span className="text-rose-600 dark:text-rose-300">
                            {fmtMoney(due, detail.currency)} {t("due")}
                          </span>
                        )}
                        {paid === 0 && due === 0 && t("No payments yet")}
                      </p>
                    );
                  })()
                )}
              </div>
              <div className="rounded-xl border border-border/60">
                {detail.lines
                  .filter((l) => l.key !== "vat")
                  .map((l) => (
                    <div
                      key={l.key}
                      className="flex items-center justify-between border-b border-border/40 px-4 py-2 text-sm last:border-0"
                    >
                      <span>{l.label}</span>
                      <span className="font-medium">
                        {fmtMoney(l.amount, detail.currency)}
                      </span>
                    </div>
                  ))}
                {(() => {
                  const vatLine = detail.lines.find((l) => l.key === "vat");
                  const net = detail.lines
                    .filter((l) => l.key !== "vat")
                    .reduce((s, l) => s + l.amount, 0);
                  return (
                    <>
                      <div className="flex items-center justify-between border-t border-border/60 bg-muted/30 px-4 py-2 text-sm">
                        <span className="text-muted-foreground">
                          {t("Subtotal")}
                        </span>
                        <span className="font-medium">
                          {fmtMoney(net, detail.currency)}
                        </span>
                      </div>
                      {vatLine && (
                        <div className="flex items-center justify-between border-t border-border/40 px-4 py-2 text-sm">
                          <span className="text-muted-foreground">
                            {vatLine.label}
                          </span>
                          <span className="font-medium">
                            {fmtMoney(vatLine.amount, detail.currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between bg-muted/50 px-4 py-2.5 text-sm font-semibold">
                        <span>{t("Total")}</span>
                        <span>{fmtMoney(detail.total, detail.currency)}</span>
                      </div>
                    </>
                  );
                })()}
              </div>
              {detail.kwh !== undefined && (
                <p className="text-xs text-muted-foreground">
                  {t("Based on {kwh} kWh consumption.", { kwh: detail.kwh })}
                </p>
              )}
              {detail.status !== "paid" && detail.status !== "void" && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5" />
                  {t("Due")} {formatDueDate(detail.dueDate)}
                  {isBillOverdueLike(detail) && (
                    <span className="font-medium text-rose-600 dark:text-rose-400">
                      · {t("overdue")}
                    </span>
                  )}
                </p>
              )}
              {canOverride && detail.clientInfo?.status !== "archived" && (
                <div className="flex items-center justify-between border-t pt-3">
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Deleting removes the bill permanently — only possible while no payments were recorded.",
                    )}
                  </p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        data-testid="delete-bill"
                      >
                        <Trash2 className="size-3.5" />
                        {t("Delete bill")}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {t("Delete this bill?")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {t(
                            "The bill for {client} ({period}, {amount}) will be removed permanently. A bill with any recorded collection must be retained.",
                            {
                              client: clientName(detail.clientId),
                              period: periodLabel(detail.year, detail.month),
                              amount: fmtMoney(detail.total, detail.currency),
                            },
                          )}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => onDelete(detail)}
                          disabled={!!deletingId}
                          data-testid="delete-bill-confirm"
                        >
                          {t("Delete permanently")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
  );
}
