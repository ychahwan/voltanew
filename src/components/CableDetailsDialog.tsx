import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Link } from "react-router";
import { Cable, ReceiptText, Tv } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CableDoc = any;

interface CableDetailsDialogProps {
  cableId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Pop-up details view for a single TV cable: identity, pricing, status. */
export function CableDetailsDialog({
  cableId,
  open,
  onOpenChange,
}: CableDetailsDialogProps) {
  const { t } = useLanguage();
  const cable = useQuery(
    api.network.getTvCable,
    cableId ? { id: cableId as any } : "skip",
  ) as CableDoc | null | undefined;
  const bills = useQuery(
    api.bills.listForClient,
    cable ? { clientId: cable.clientId } : "skip",
  ) as { _id: string; year: number; month: number; status: string }[] | undefined;
  const cabinets = useQuery(
    api.cabinets.list,
    cable ? {} : "skip",
  ) as { _id: string; code: string; name: string }[] | undefined;
  const cabinetCode = cable
    ? (cabinets?.find((c) => c._id === cable.cabinetId)?.code ??
      String(cable.cabinetId))
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cable className="size-5 text-sky-600 dark:text-sky-300" />
            {t("TV Cable {code}", { code: cable?.code ?? "…" })}
          </DialogTitle>
          <DialogDescription>
            {t("Configuration, pricing and status of this cable.")}
          </DialogDescription>
        </DialogHeader>
        {cable === undefined ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : cable === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("Cable not found.")}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t("Code")}</p>
                <p className="font-mono font-medium">{cable.code}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Status")}</p>
                <p className="font-medium capitalize">{t(cable.status)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Pricing mode")}</p>
                <p className="capitalize">{cable.priceMode ? t(cable.priceMode) : t("official")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Price")}</p>
                <p className="font-medium">
                  {cable.priceMode === "percent"
                    ? t("{percent}% of official", { percent: cable.percentOf ?? 100 })
                    : cable.price !== undefined
                      ? fmtMoney(cable.price)
                      : t("Official price")}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Billing")}</p>
                <p className="flex items-center gap-1.5">
                  {cable.waived ? (
                    <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                      {t("Waived — excluded from billing")}
                    </Badge>
                  ) : (
                    t("Billed monthly")
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Cabinet")}</p>
                <p className="flex items-center gap-1 font-mono text-xs">
                  <Tv className="size-3.5 text-muted-foreground" />
                  <Link
                    to={`/app/cabinets/${cable.cabinetId}`}
                    className="text-primary hover:underline"
                  >
                    {cabinetCode}
                  </Link>
                </p>
              </div>
            </div>
            <Separator />
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <ReceiptText className="size-4 text-primary" /> {t("Recent bills for this client")}
              </p>
              {bills === undefined ? (
                <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
              ) : bills.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("No bills yet.")}</p>
              ) : (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                  {bills.slice(0, 6).map((b) => (
                    <div
                      key={b._id}
                      className="flex items-center justify-between text-sm"
                    >
                      <span>
                        {b.month}/{String(b.year).slice(2)}
                      </span>
                      <Badge
                        variant="outline"
                        className="h-5 px-1.5 text-[10px] capitalize"
                      >
                        {t(b.status)}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
