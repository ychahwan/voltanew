import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Printer, X } from "lucide-react";
import {
  PREVIEW_CSS,
  printReceiptsHtml,
  receiptHtml,
} from "@/lib/receipt";
import { useLanguage } from "@/lib/i18n";

/**
 * Bill/receipt popup. Shows a print-style preview of one bill (or a comma
 * list of ids) inside a dialog and prints via a hidden iframe, so the user
 * never leaves the current page.
 */
export function BillPopup({
  billId,
  ids,
  open,
  onOpenChange,
}: {
  /** single bill id */
  billId?: string;
  /** batch mode: comma-separated ids (e.g. after settling) */
  ids?: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const idList = ids ?? (billId ? [billId] : []);
  const bills = useQuery(
    api.bills.listForPrint,
    open && idList.length > 0 ? { ids: idList } : "skip",
  );

  const html = bills
    ? bills.map((b) => receiptHtml(b, b.tenantName, b.stationStatus ?? "operational")).join("")
    : "";

  const handlePrint = () => {
    if (!bills || bills.length === 0) return;
    printReceiptsHtml(html, `Bill statements (${bills.length})`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Printer className="size-5 text-primary" />
            {t("Bill statements")}{bills && bills.length > 1 ? ` (${bills.length})` : ""}
          </DialogTitle>
          <DialogDescription>
            {t("Preview below, then print — you'll stay on this page.")}
          </DialogDescription>
        </DialogHeader>

        <style>{PREVIEW_CSS}</style>
        <div className="receipt-preview min-h-40 flex-1 overflow-y-auto rounded-lg border bg-muted/30 p-3">
          {!bills ? (
            <p className="py-16 text-center text-sm text-muted-foreground">{t("Preparing statement…")}</p>
          ) : bills.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {t("No statement to show — the bill may be unavailable.")}
            </p>
          ) : (
            bills.map((b) => (
              <div key={b._id} dangerouslySetInnerHTML={{ __html: receiptHtml(b, b.tenantName, b.stationStatus ?? "operational") }} />
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2">
          <p className="text-xs text-muted-foreground">
            {bills && bills.length > 0
              ? t("{count} statement(s) ready", { count: bills.length })
              : ""}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              <X className="size-4" /> {t("Close")}
            </Button>
            <Button onClick={handlePrint} disabled={!bills || bills.length === 0}>
              <Printer className="size-4" /> {t("Print")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
