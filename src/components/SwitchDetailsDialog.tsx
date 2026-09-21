import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  Cable,
  Gauge,
  ReceiptText,
  Zap,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { MONTH_NAMES, fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SwitchDoc = any;

interface SwitchDetailsDialogProps {
  switchId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Pop-up details view for a single switch: identity, billing, readings. */
export function SwitchDetailsDialog({
  switchId,
  open,
  onOpenChange,
}: SwitchDetailsDialogProps) {
  const { t } = useLanguage();
  const sw = useQuery(
    api.network.getSwitch,
    switchId ? { id: switchId as any } : "skip",
  ) as SwitchDoc | null | undefined;
  const readings = useQuery(
    api.readings.forSwitch,
    switchId ? { switchId: switchId as any } : "skip",
  ) as
    | { _id: string; year: number; month: number; prevValue: number; currValue: number; kwh: number; via?: string }[]
    | undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="size-5 text-amber-600 dark:text-amber-300" />
            {t("Switch {code}", { code: sw?.code ?? "…" })}
          </DialogTitle>
          <DialogDescription>
            {t("Full details, billing configuration and reading history.")}
          </DialogDescription>
        </DialogHeader>
        {sw === undefined ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : sw === null ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t("Switch not found.")}
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">{t("Code")}</p>
                <p className="font-mono font-medium">{sw.code}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Cable code")}</p>
                <p className="flex items-center gap-1 font-mono font-medium">
                  <Cable className="size-3.5 text-sky-600 dark:text-sky-300" /> {sw.cableCode}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Type")}</p>
                <Badge className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                  {sw.type}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Billing")}</p>
                <p>{sw.billingMode === "consumption" ? t("Per kWh") : t("Fixed sum")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Price override")}</p>
                <p>{sw.price !== undefined ? fmtMoney(sw.price, "USD") : t("official")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("Status")}</p>
                <p className="font-medium">{t(sw.status)}</p>
              </div>
            </div>
            <Separator />
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                <Gauge className="size-4 text-primary" /> {t("Reading history")}
              </p>
              {readings === undefined ? (
                <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
              ) : readings.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("No readings yet.")}</p>
              ) : (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {readings.map((r) => (
                    <div key={r._id} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-1.5">
                        <ReceiptText className="size-3.5 text-muted-foreground" />
                        {MONTH_NAMES[r.month - 1]} {r.year}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {r.currValue.toLocaleString()}
                        <span className="font-medium text-foreground">{r.kwh} kWh</span>
                        {r.via === "ai" && (
                          <Badge variant="outline" className="h-4 px-1 text-[10px]">AI</Badge>
                        )}
                      </span>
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
