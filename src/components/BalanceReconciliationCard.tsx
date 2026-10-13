import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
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
} from "@/components/ui/alert-dialog";

type PreviewRow = {
  clientId: Id<"clients">;
  code: string;
  name: string;
  storedBalanceDue: number;
  authoritativeBalanceDue: number;
  difference: number;
};

type Props = {
  tenantId: Id<"tenants">;
  currency: string;
};

/** Admin-only, explicit review path for correcting legacy cached balances. */
export function BalanceReconciliationCard({ tenantId, currency }: Props) {
  const { t } = useLanguage();
  const [active, setActive] = useState(false);
  const [cursor, setCursor] = useState<string | undefined>();
  const [selected, setSelected] = useState<PreviewRow | null>(null);
  const [saving, setSaving] = useState(false);
  const preview = useQuery(
    api.clientBalance.previewReconciliation,
    active ? { tenantId, cursor } : "skip",
  );
  const applyReconciliation = useMutation(api.clientBalance.applyReconciliation);

  const applySelected = async () => {
    if (!selected || saving) return;
    setSaving(true);
    try {
      await applyReconciliation({
        tenantId,
        confirm: "RECONCILE_REVIEWED_BALANCES",
        items: [{
          clientId: selected.clientId,
          expectedStoredBalanceDue: selected.storedBalanceDue,
          expectedAuthoritativeBalanceDue: selected.authoritativeBalanceDue,
        }],
      });
      toast.success(t("Balance correction recorded in history"));
      setSelected(null);
    } catch (error) {
      toast.error(friendlyError(error, t("Could not reconcile this balance")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="rounded-xl border p-4" aria-labelledby="balance-reconciliation-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <h3 id="balance-reconciliation-title" className="font-medium">
              {t("Legacy balance review")}
            </h3>
            <p className="max-w-2xl text-sm text-muted-foreground">
              {t("Compare cached client balances with non-void bills less approved payments. This does not change bills or payments; corrections require an administrator to review each client and are recorded in history.")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (active) {
                setActive(false);
                setCursor(undefined);
                setSelected(null);
              } else {
                setCursor(undefined);
                setActive(true);
              }
            }}
          >
            {active ? t("Hide review") : t("Preview balances")}
          </Button>
        </div>

        {active && (
          <div className="mt-4 space-y-3 border-t pt-4" aria-live="polite">
            {!preview ? (
              <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
            ) : preview.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No clients are available for review.")}</p>
            ) : (
              <>
                {preview.rows.map((row) => (
                  <div key={row.clientId} className="flex flex-col gap-3 rounded-lg bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-medium">{row.name} · {row.code}</p>
                      <p className="text-xs text-muted-foreground">
                        {t("Cached: {cached} · From bills/payments: {calculated}", {
                          cached: fmtMoney(row.storedBalanceDue, currency),
                          calculated: fmtMoney(row.authoritativeBalanceDue, currency),
                        })}
                      </p>
                    </div>
                    {row.difference === 0 ? (
                      <span className="text-xs text-muted-foreground">{t("Matches")}</span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelected(row)}
                      >
                        {t("Review correction")}
                      </Button>
                    )}
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    {t("One client per page. Re-preview if bills, payments, or the cached value changes before approval.")}
                  </p>
                  {!preview.isDone && preview.continueCursor && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setCursor(preview.continueCursor ?? undefined)}
                    >
                      {t("Next client")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <AlertDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setSelected(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Confirm client balance correction")}</AlertDialogTitle>
            <AlertDialogDescription>
              {selected
                ? t("Set {name} ({code}) from {cached} to {calculated}? The server will verify the preview is still current and record this change in tenant history.", {
                    name: selected.name,
                    code: selected.code,
                    cached: fmtMoney(selected.storedBalanceDue, currency),
                    calculated: fmtMoney(selected.authoritativeBalanceDue, currency),
                  })
                : t("No client selected.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!selected || saving}
              onClick={(event) => {
                event.preventDefault();
                void applySelected();
              }}
            >
              {saving ? t("Saving…") : t("Apply reviewed correction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
