import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { balanceReviewStatus } from "@/lib/balance-review-layout";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  Search,
} from "lucide-react";
import { Input } from "@/components/ui/input";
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
  const [search, setSearch] = useState("");
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const preview = useQuery(
    api.clientBalance.previewReconciliation,
    active ? { tenantId, cursor } : "skip",
  );
  const applyReconciliation = useMutation(api.clientBalance.applyReconciliation);
  const pageRows = preview?.rows ?? [];
  const searchTerm = search.trim().toLocaleLowerCase();
  const differenceCount = pageRows.filter((row) => balanceReviewStatus(row.difference) === "needs_review").length;
  const filteredRows = pageRows.filter((row) => {
    const matchesSearch = `${row.name} ${row.code}`.toLocaleLowerCase().includes(searchTerm);
    return matchesSearch && (!differencesOnly || balanceReviewStatus(row.difference) === "needs_review");
  });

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
      <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5" aria-labelledby="balance-reconciliation-title">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ClipboardCheck className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-1">
              <h3 id="balance-reconciliation-title" className="font-semibold tracking-tight">
                {t("Legacy balance review")}
              </h3>
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                {t("Use non-void bills minus approved payments to check saved client balances. Corrections are optional, one at a time, and recorded in History.")}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant={active ? "secondary" : "outline"}
            className="shrink-0 gap-2 sm:mt-0.5"
            aria-expanded={active}
            aria-controls="balance-reconciliation-preview"
            onClick={() => {
              if (active) {
                setActive(false);
                setCursor(undefined);
                setSelected(null);
                setSearch("");
                setDifferencesOnly(false);
              } else {
                setCursor(undefined);
                setActive(true);
              }
            }}
          >
            {active ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            {active ? t("Close preview") : t("Preview balances")}
          </Button>
        </div>

        {active && (
          <div
            id="balance-reconciliation-preview"
            className="mt-5 space-y-3 border-t pt-4"
            aria-live="polite"
            aria-busy={!preview}
          >
            {!preview ? (
              <div className="flex items-center gap-2 rounded-xl border bg-muted/20 px-4 py-3 text-sm text-muted-foreground" role="status">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                {t("Loading…")}
              </div>
            ) : preview.rows.length === 0 ? (
              <div className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground" role="status">
                {t("No clients are available for review.")}
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_auto] sm:items-center">
                  <label className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder={t("Search this page by name or code…")}
                      aria-label={t("Search this page by name or code…")}
                      className="pl-9"
                    />
                  </label>
                  <label className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={differencesOnly}
                      onChange={(event) => setDifferencesOnly(event.target.checked)}
                    />
                    {t("Differences only")}
                  </label>
                </div>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {t("Showing {visible} of {total} clients on this page ({differences} differences).", {
                    visible: filteredRows.length,
                    total: preview.rows.length,
                    differences: differenceCount,
                  })}
                </p>
                {filteredRows.map((row) => {
                  const status = balanceReviewStatus(row.difference);
                  const matches = status === "matches";
                  return (
                    <article
                      key={row.clientId}
                      className="grid gap-4 rounded-xl border bg-background p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
                    >
                      <div className="min-w-0 space-y-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h4 className="min-w-0 truncate text-sm font-semibold" title={row.name}>
                            {row.name}
                          </h4>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {row.code}
                          </Badge>
                        </div>
                        <dl className="grid grid-cols-2 gap-3 sm:max-w-lg sm:gap-6">
                          <div className="min-w-0 space-y-0.5">
                            <dt className="text-xs text-muted-foreground">{t("Saved balance")}</dt>
                            <dd className="truncate text-sm font-semibold tabular-nums">
                              {fmtMoney(row.storedBalanceDue, currency)}
                            </dd>
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <dt className="text-xs text-muted-foreground">{t("Calculated balance")}</dt>
                            <dd className="truncate text-sm font-semibold tabular-nums">
                              {fmtMoney(row.authoritativeBalanceDue, currency)}
                            </dd>
                          </div>
                        </dl>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
                        {matches ? (
                          <Badge className="border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 aria-hidden="true" />
                            {t("Matches")}
                          </Badge>
                        ) : (
                          <Badge className="border-transparent bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                            <AlertTriangle aria-hidden="true" />
                            {t("Difference found")}
                          </Badge>
                        )}
                        {!matches && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-2"
                            onClick={() => setSelected(row)}
                          >
                            <ClipboardCheck className="size-4" aria-hidden="true" />
                            {t("Review correction")}
                          </Button>
                        )}
                      </div>
                    </article>
                  );
                })}
                {filteredRows.length === 0 && (
                  <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground" role="status">
                    {t("No clients match these filters.")}
                  </p>
                )}
                <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm leading-5 text-muted-foreground">
                    {t("Review up to 25 clients per page. Corrections are still confirmed individually. Re-preview if source data changes before approval.")}
                  </p>
                  {!preview.isDone && preview.continueCursor && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0 gap-2 sm:self-start"
                      onClick={() => setCursor(preview.continueCursor ?? undefined)}
                    >
                      {t("Next 25 clients")}
                      <ArrowRight className="size-4" aria-hidden="true" />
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
