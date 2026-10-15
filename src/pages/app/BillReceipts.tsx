import { useEffect, useRef } from "react";
import { useQuery } from "convex/react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Printer } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { PRINT_CSS, receiptHtml } from "@/lib/receipt";

/** Standalone statement print route; the server normalizes and scopes each ID. */
export default function BillReceipts() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { id } = useParams();
  const [params] = useSearchParams();
  const idsParam = params.get("ids");
  const ids = id
    ? [id]
    : (idsParam ?? "").split(",").map((value) => value.trim()).filter(Boolean).slice(0, 20);
  const bills = useQuery(api.bills.listForPrint, { ids });
  const printedIds = useRef<string | null>(null);

  useEffect(() => {
    if (!bills || bills.length === 0) return;
    const key = bills.map((bill) => bill._id).join(",");
    if (printedIds.current === key) return;
    printedIds.current = key;
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [bills]);

  return (
    <div className="min-h-screen bg-muted/40">
      <style>{PRINT_CSS}{"@media print { .toolbar { display: none !important; } }"}</style>
      <div className="toolbar mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3 print:hidden">
        <Button variant="ghost" size="sm" onClick={() => {
          if (window.history.length > 1) void navigate(-1);
          else void navigate("/app/bills");
        }}>
          <ArrowLeft className="mr-1.5 size-4" /> {t("Back")}
        </Button>
        <Button size="sm" disabled={!bills || bills.length === 0} onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" /> {t("Print")}
        </Button>
      </div>
      <div id="receipts">
        {!bills ? (
          <p className="py-24 text-center text-sm text-muted-foreground">{t("Preparing bill statements…")}</p>
        ) : bills.length === 0 ? (
          <p className="py-24 text-center text-sm text-muted-foreground">
            {t("No bill statements to show — the bills may be unavailable.")}
          </p>
        ) : (
          bills.map((bill) => (
            <div key={bill._id} dangerouslySetInnerHTML={{
              __html: receiptHtml(bill, bill.tenantName, bill.stationStatus ?? "operational"),
            }} />
          ))
        )}
      </div>
    </div>
  );
}
