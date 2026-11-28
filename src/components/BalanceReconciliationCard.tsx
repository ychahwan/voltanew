import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  ArrowRight,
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
  const preview = useQuery(
    api.clientBalance.previewReconciliation,
    active ? { tenantId, cursor } : "skip",
  );
  const applyReconciliation = useMutation(
    api.clientBalance.applyReconciliation,
  );
  const pageRows = preview?.rows ?? [];
  const searchTerm = search.trim().toLocaleLowerCase();
  const filteredRows = pageRows.filter((row) =>
    `${row.name} ${row.code}`.toLocaleLowerCase().includes(searchTerm),
  );

  useEffect(() => {
    if (!active || !preview || preview.rows.length > 0 || preview.isDone)
      return;
    const nextCursor = preview.continueCursor;
    if (!nextCursor) return;
    const timer = window.setTimeout(() => setCursor(nextCursor), 0);
    return () => window.clearTimeout(timer);
  }, [active, preview]);

  const applySelected = async () => {
    if (!selected || saving) return;
    setSaving(true);
    try {
      await applyReconciliation({
        tenantId,
        confirm: "RECONCILE_REVIEWED_BALANCES",
        items: [
          {
            clientId: selected.clientId,
            expectedStoredBalanceDue: selected.storedBalanceDue,
            expectedAuthoritativeBalanceDue: selected.authoritativeBalanceDue,
          },
        ],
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
      <section
        className="rounded-xl border bg-card px-3 py-2.5 sm:px-4"
        aria-labelledby="balance-reconciliation-title"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <ClipboardCheck className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="balance-reconciliation-title"
                className="text-sm font-semibold"
              >
                {t("Client balance review")}
              </h2>
              {!active && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Check saved balances against bills and approved payments.",
                  )}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant={active ? "secondary" : "outline"}
            size="sm"
            className="ms-auto gap-2"
            aria-expanded={active}
            aria-controls="balance-reconciliation-preview"
            onClick={() => {
              if (active) {
                setActive(false);
                setCursor(undefined);
                setSelected(null);
                setSearch("");
              } else {
                setCursor(undefined);
                setActive(true);
              }
            }}
          >
            {active ? (
              <EyeOff className="size-4" aria-hidden="true" />
            ) : (
              <Eye className="size-4" aria-hidden="true" />
            )}
            {active ? t("Close review") : t("Check balances")}
          </Button>
        </div>

        {active && (
          <div
            id="balance-reconciliation-preview"
            className="mt-2.5 space-y-3 border-t pt-3"
            aria-live="polite"
            aria-busy={
              !preview || (preview.rows.length === 0 && !preview.isDone)
            }
          >
            <p className="max-w-prose text-xs leading-relaxed text-muted-foreground">
              {t(
                "Find saved client balances that differ from non-void bills minus approved payments. Only differences are listed; corrections are confirmed one client at a time and recorded in History.",
              )}
            </p>
            {!preview ? (
              <div
                className="flex items-center gap-2 rounded-xl border bg-muted/20 px-4 py-3 text-sm text-muted-foreground"
                role="status"
              >
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
                {t("Loading…")}
              </div>
            ) : preview.rows.length === 0 && !preview.isDone ? (
              <div
                className="flex items-center gap-2 rounded-xl border bg-muted/20 px-4 py-3 text-sm text-muted-foreground"
                role="status"
              >
                <LoaderCircle
                  className="size-4 animate-spin"
                  aria-hidden="true"
                />
                {t("Checking clients for balance differences…")}
              </div>
            ) : preview.rows.length === 0 ? (
              <div
                className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
                role="status"
              >
                {t(
                  "All client balances match their bills and approved payments. No corrections need review.",
                )}
              </div>
            ) : (
              <>
                <div className="max-w-md">
                  <label className="relative block">
                    <Search
                      className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder={t(
                        "Search these mismatches by name or code…",
                      )}
                      aria-label={t("Search these mismatches by name or code…")}
                      className="ps-9"
                    />
                  </label>
                </div>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {t(
                    "Showing {visible} of {total} balance differences found.",
                    {
                      visible: filteredRows.length,
                      total: preview.rows.length,
                    },
                  )}
                </p>
                {filteredRows.map((row) => (
                  <article
                    key={row.clientId}
                    className="grid gap-4 rounded-xl border bg-background p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
                  >
                    <div className="min-w-0 space-y-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h4
                          className="min-w-0 truncate text-sm font-semibold"
                          title={row.name}
                        >
                          {row.name}
                        </h4>
                        <Badge variant="outline" className="font-mono text-xs">
                          {row.code}
                        </Badge>
                      </div>
                      <dl className="grid grid-cols-2 gap-3 sm:max-w-lg sm:gap-6">
                        <div className="min-w-0 space-y-0.5">
                          <dt className="text-xs text-muted-foreground">
                            {t("Saved balance")}
                          </dt>
                          <dd className="truncate text-sm font-semibold tabular-nums">
                            {fmtMoney(row.storedBalanceDue, currency)}
                          </dd>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <dt className="text-xs text-muted-foreground">
                            {t("Calculated balance")}
                          </dt>
                          <dd className="truncate text-sm font-semibold tabular-nums">
                            {fmtMoney(row.authoritativeBalanceDue, currency)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
                      <Badge className="border-transparent bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                        <AlertTriangle aria-hidden="true" />
                        {t("Difference found")}
                      </Badge>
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
                    </div>
                  </article>
                ))}
                {filteredRows.length === 0 && (
                  <p
                    className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
                    role="status"
                  >
                    {t("No clients match these filters.")}
                  </p>
                )}
                {!preview.isDone && preview.continueCursor && (
                  <div className="flex justify-end border-t pt-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0 gap-2 sm:self-start"
                      onClick={() =>
                        setCursor(preview.continueCursor ?? undefined)
                      }
                    >
                      {t("Find more mismatches")}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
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
            <AlertDialogTitle>
              {t("Confirm client balance correction")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selected
                ? t(
                    "Set {name} ({code}) from {cached} to {calculated}? The server will verify the preview is still current and record this change in tenant history.",
                    {
                      name: selected.name,
                      code: selected.code,
                      cached: fmtMoney(selected.storedBalanceDue, currency),
                      calculated: fmtMoney(
                        selected.authoritativeBalanceDue,
                        currency,
                      ),
                    },
                  )
                : t("No client selected.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t("Cancel")}
            </AlertDialogCancel>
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
