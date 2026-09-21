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
  type ReceiptBill,
} from "@/lib/receipt";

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
  const idList = ids ?? (billId ? [billId] : []);
  const bills = useQuery(
    api.bills.listForPrint,
    open && idList.length > 0 ? { ids: idList as any } : "skip",
  ) as ReceiptBill[] | undefined;

  const html = bills
    ? bills.map((b) => receiptHtml(b, b.tenantName, b.stationStatus ?? "operational")).join("")
    : "";

  const handlePrint = () => {
    if (!bills || bills.length === 0) return;
    printReceiptsHtml(html, `Receipts (${bills.length})`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Printer className="size-5 text-primary" />
            Bill receipt{bills && bills.length > 1 ? `s (${bills.length})` : ""}
          </DialogTitle>
          <DialogDescription>
            Preview below, then print — you'll stay on this page.
          </DialogDescription>
        </DialogHeader>

        <style>{PREVIEW_CSS}</style>
        <div className="receipt-preview min-h-40 flex-1 overflow-y-auto rounded-lg border bg-muted/30 p-3">
          {!bills ? (
            <p className="py-16 text-center text-sm text-muted-foreground">Preparing receipt…</p>
          ) : bills.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              No receipt to show — the bill may be voided or unavailable.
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
              ? `${bills.length} receipt${bills.length === 1 ? "" : "s"} ready`
              : ""}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              <X className="size-4" /> Close
            </Button>
            <Button onClick={handlePrint} disabled={!bills || bills.length === 0}>
              <Printer className="size-4" /> Print
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
