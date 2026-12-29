import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { fmtMoney, periodLabel } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import type { Bill } from "./bill-detail-dialog";

type VoidTarget = Pick<Bill, "_id" | "year" | "month" | "total" | "currency">;

export function BillVoidDialog({
  target,
  pending,
  clientName,
  onClose,
  onConfirm,
}: {
  target: VoidTarget | null;
  pending: boolean;
  clientName: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { t } = useLanguage();

  return (
    <AlertDialog
      open={!!target}
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Void this bill?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {target &&
              t(
                "Void the bill for {client} ({period}, {amount})? Bills with any recorded collection cannot be voided.",
                {
                  client: clientName,
                  period: periodLabel(target.year, target.month),
                  amount: fmtMoney(target.total, target.currency),
                },
              )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              void onConfirm();
            }}
          >
            {pending ? t("Voiding…") : t("Void bill")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
