import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fmtMoney, periodLabel } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import { LIMITS } from "@/lib/limits";
import type { Bill } from "./bill-detail-dialog";

type OverrideStatus = "paid" | "partial" | "open";

export function BillOverrideDialog({
  target,
  clientName,
  status,
  onStatusChange,
  amount,
  onAmountChange,
  note,
  onNoteChange,
  printReceipt,
  onPrintReceiptChange,
  pending,
  onClose,
  onApply,
}: {
  target: Bill | null;
  clientName: (id: Bill["clientId"]) => string;
  status: OverrideStatus;
  onStatusChange: (status: OverrideStatus) => void;
  amount: string;
  onAmountChange: (amount: string) => void;
  note: string;
  onNoteChange: (note: string) => void;
  printReceipt: boolean;
  onPrintReceiptChange: (print: boolean) => void;
  pending: boolean;
  onClose: () => void;
  onApply: () => Promise<void>;
}) {
  const { t } = useLanguage();
  const currency = target?.currency;
  const paid = target?.paidAmount ?? 0;
  const due = Math.max(0, (target?.total ?? 0) - paid);

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="size-4 text-primary" /> {t("Pay bill")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Office adjustment. Payments are reconciled automatically — the collected total lands exactly on the target you pick, real collector payments are kept, and the client's balance is recalculated.",
            )}
          </DialogDescription>
        </DialogHeader>
        {target && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {clientName(target.clientId)} ·{" "}
              {periodLabel(target.year, target.month)} ·{" "}
              <span className="font-medium text-foreground">
                {fmtMoney(target.total, currency)}
              </span>{" "}
              {t("total, {paid} approved, {due} due", {
                paid: fmtMoney(paid, currency),
                due: fmtMoney(due, currency),
              })}
            </p>
            <div className="space-y-1.5">
              <Label>{t("New status")}</Label>
              <Select
                value={status}
                onValueChange={(value) => {
                  if (value === "paid" || value === "partial" || value === "open")
                    onStatusChange(value);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="paid">{t("Paid in full")}</SelectItem>
                  <SelectItem value="partial">{t("Partially paid")}</SelectItem>
                  <SelectItem value="open">{t("Reopen (undo override)")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {status === "partial" && (
              <div className="space-y-1.5">
                <Label>{t("Total collected so far")}</Label>
                <Input
                  maxLength={LIMITS.numeric}
                  value={amount}
                  onChange={(event) => onAmountChange(event.target.value)}
                  inputMode="decimal"
                  placeholder="e.g. 8.00"
                />
                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => onAmountChange((paid / 100).toFixed(2))}
                  >
                    {t("Keep approved ({amount})", {
                      amount: fmtMoney(paid, currency),
                    })}
                  </button>
                  <span className="text-muted-foreground">·</span>
                  <span className="text-muted-foreground">
                    {t("Remaining: {amount}", {
                      amount: fmtMoney(
                        Math.max(0, target.total - (parseFloat(amount) * 100 || 0)),
                        currency,
                      ),
                    })}
                  </span>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>{t("Note (optional)")}</Label>
              <Input
                maxLength={LIMITS.shortText}
                value={note}
                onChange={(event) => onNoteChange(event.target.value)}
                placeholder="e.g. settled at office"
              />
            </div>
            {status === "paid" && due > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {t(
                  "{amount} is still uncollected — marking paid will record an office adjustment payment of that amount.",
                  { amount: fmtMoney(due, currency) },
                )}
              </p>
            )}
          </div>
        )}
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={printReceipt}
              onChange={(event) => onPrintReceiptChange(event.target.checked)}
            />
            {t("Print receipt after applying")}
          </label>
          <Button
            disabled={pending || target?.clientInfo?.status === "archived"}
            onClick={onApply}
          >
            {pending ? t("Applying…") : t("Apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
