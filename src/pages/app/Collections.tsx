import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { CheckCheck, Trash2 } from "lucide-react";
import {
  buildClientIndex,
  clientLabelFromIndex,
  clientCodeFromIndex,
  recordedMatch,
  resolveBulkScope,
  totalsWithFallback,
} from "@/lib/collections-view";
import { paymentTotals, type CurrencyTotals } from "@/lib/payments";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DataTable, type Column } from "@/components/DataTable";
import { BillPopup } from "@/components/BillPopup";
import { fmtMoney, periodLabel, PAYMENT_STATUS_STYLE } from "@/lib/format";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { useLanguage } from "@/lib/i18n";
import {
  BadgeCheck,
  Banknote,
  Check,
  Clock,
  HandCoins,
  MapPin,
  ReceiptText,
  UserRound,
  X,
} from "lucide-react";
import { Link } from "react-router";

type Payment = {
  _id: Id<"payments">;
  billId: string;
  clientId: string;
  amount: number;
  currency: string;
  method: "cash" | "transfer";
  note?: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  // joined by payments.listWithBill
  billYear?: number;
  billMonth?: number;
  billNumber?: number;
  collectorName?: string;
  clientZone?: string;
};

type Client = { _id: string; name: string; family?: string; code: string };

export default function Collections() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const role = user?.role;
  const canReview =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;

  const payments = useQuery(api.payments.listWithBill, {}) as
    | Payment[]
    | undefined;
  // Only name/family/code are needed here — clients.list reads just the
  // clients table (withMeta also scans cables/switches/cabinets for network
  // metadata this page never shows).
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const approve = useMutation(api.payments.approve);
  const approveMany = useMutation(api.payments.approveMany);
  const reject = useMutation(api.payments.reject);
  const removeMany = useMutation(api.payments.removeMany);

  // Bill receipt popup — opened by clicking a row's bill reference.
  const [popupBillId, setPopupBillId] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Table selection (row checkboxes) and the active filter state, reported
  // by DataTable — together they decide what the bulk-approve button does.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  // Visible row keys reported by DataTable (its filters + search applied).
  // The totals card and bulk scope consume these directly — no duplicated
  // filter/search logic to drift out of sync with the table. Until the first
  // report arrives (one effect tick after mount) the card falls back to the
  // all-time totals instead of flashing zeros.
  const [visibleKeys, setVisibleKeys] = useState<string[]>([]);
  const [visibleReady, setVisibleReady] = useState(false);
  // One-shot: after the table's first report, the keys above are trusted.
  const handleVisibleKeys = useCallback((keys: string[]) => {
    setVisibleKeys(keys);
    setVisibleReady(true);
  }, []);
  const pendingCount = (payments ?? []).filter((p) => p.status === "pending").length;
  const pendingTotal = pendingCount;
  // Distinct filter options derived from live data.
  const collectorOptions = [
    ...new Set(
      (payments ?? [])
        .map((p) => p.collectorName ?? "")
        .filter((n) => n && n !== "—"),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const zoneOptions = [
    ...new Set(
      (payments ?? [])
        .map((p) => p.clientZone ?? "")
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const noZone = (payments ?? []).some((p) => !p.clientZone);

  // O(1) client name/code lookups (was: per-row array scans).
  const clientIndex = useMemo(() => buildClientIndex(clients), [clients]);
  const clientName = (id: string) => clientLabelFromIndex(clientIndex, id);
  const clientCode = (id: string) => clientCodeFromIndex(clientIndex, id);

  // Rows the table currently shows (its filters + search applied), reported
  // via onVisibleRowsChange. Everything below consumes these keys directly —
  // a single source of truth, no duplicated filter/search semantics.
  const paymentsById = useMemo(
    () => new Map<string, Payment>((payments ?? []).map((p) => [p._id, p])),
    [payments],
  );
  const visibleRows = useMemo(
    () =>
      visibleReady
        ? (visibleKeys.map((k) => paymentsById.get(k)).filter(Boolean) as Payment[])
        : (payments ?? []),
    [visibleReady, visibleKeys, paymentsById, payments],
  );

  // Scope resolution for the bulk button: explicit selection wins, then the
  // rows the table currently shows, then every pending collection. Selection
  // is intersected with the visible set, so rows the user filtered out no
  // longer silently drive the bulk scope.
  const pendingRows = useMemo(
    () => (payments ?? []).filter((p) => p.status === "pending"),
    [payments],
  );
  const filteredPending = useMemo(
    () => visibleRows.filter((p) => p.status === "pending"),
    [visibleRows],
  );
  const visibleKeySet = useMemo(() => new Set(visibleKeys), [visibleKeys]);
  const selectedVisiblePending = useMemo(
    () =>
      selectedIds.filter(
        (id) => visibleKeySet.has(id) && pendingRows.some((p) => p._id === id),
      ),
    [selectedIds, visibleKeySet, pendingRows],
  );
  const selectedDeletableIds = useMemo(
    () => selectedIds
      .filter((id) => visibleKeySet.has(id))
      .map((id) => paymentsById.get(id))
      .filter((payment): payment is Payment =>
        payment !== undefined && payment.status !== "approved",
      )
      .map((payment) => payment._id),
    [selectedIds, visibleKeySet, paymentsById],
  );
  const narrowed = useMemo(
    () => visibleReady && visibleKeys.length < (payments ?? []).length,
    [visibleReady, visibleKeys, payments],
  );
  const bulkScope = resolveBulkScope(
    selectedVisiblePending.length,
    narrowed,
  );
  const bulkCount =
    bulkScope === "selection"
      ? selectedVisiblePending.length
      : bulkScope === "filtered"
        ? filteredPending.length
        : pendingCount;

  // Totals card mirrors the visible row set. Currencies with no visible rows
  // keep rendering (zeros) so the card doesn't vanish when a filter excludes
  // everything the user was looking at.
  const visibleTotals = useMemo(
    () => paymentTotals(visibleRows),
    [visibleRows],
  );
  // All-time baseline comes pre-aggregated from the server (per-currency
  // sums computed once in the query instead of on every client render, and
  // the subscription only tracks payments — not bills/users/network rows —
  // so unrelated changes don't invalidate the card).
  const allTotals =
    (useQuery(api.payments.totalsByCurrency) as CurrencyTotals[] | undefined) ??
    [];
  const totals = useMemo(
    () => totalsWithFallback(allTotals, visibleTotals),
    [allTotals, visibleTotals],
  );

  const doApproveBulk = async () => {
    setApproving(true);
    try {
      let approved = 0;
      let rejected = 0;
      // All scopes go through the bounded approveMany (server cap 500),
      // chunked so one click always finishes the whole set — there is no
      // unbounded tenant-wide mutation anymore.
      const ids =
        bulkScope === "selection"
          ? selectedVisiblePending
          : bulkScope === "filtered"
            ? filteredPending.map((p) => p._id)
            : pendingRows.map((p) => p._id);
      for (let i = 0; i < ids.length; i += 500) {
        const res = await approveMany({ ids: ids.slice(i, i + 500) as any });
        approved += res.approved;
        rejected += res.rejected;
      }
      if (approved === 0 && rejected === 0) {
        toast.info(t("Nothing to approve"));
      } else {
        toast.success(
          t("Approved {approved} collection(s){rejected}", {
            approved,
            rejected:
              rejected > 0
                ? t(", {count} rejected (exceeded remaining due)", { count: rejected })
                : "",
          }),
        );
      }
      setSelectionResetKey((k) => k + 1);
      setSelectedIds([]);
    } catch (e) {
      toast.error(friendlyError(e, t("Bulk approval failed")));
    } finally {
      setApproving(false);
    }
  };

  const doDeleteSelected = async () => {
    if (deleting || selectedDeletableIds.length === 0) return;
    setDeleting(true);
    let removed = 0;
    try {
      for (let i = 0; i < selectedDeletableIds.length; i += 100) {
        const result = await removeMany({ ids: selectedDeletableIds.slice(i, i + 100) });
        removed += result.removed;
      }
      toast.success(t("Deleted {count} collection(s)", { count: removed }));
      setSelectionResetKey((key) => key + 1);
      setSelectedIds([]);
    } catch (error) {
      const message = friendlyError(error, t("Failed to delete collections"));
      toast.error(removed > 0
        ? t("Deleted {count} collection(s) before an error: {error}", { count: removed, error: message })
        : message);
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<Payment>[] = [
    {
      key: "client",
      header: t("Client"),
      value: (p) => clientName(p.clientId),
      render: (p) => (
        <Link
          to={`/app/clients/${p.clientId}`}
          className="font-medium text-primary hover:underline"
        >
          {clientName(p.clientId)}
        </Link>
      ),
    },
    {
      key: "clientCode",
      header: t("Code"),
      value: (p) => clientCode(p.clientId),
      render: (p) => (
        <span className="text-muted-foreground">{clientCode(p.clientId) || "—"}</span>
      ),
    },
    {
      key: "period",
      header: t("Bill"),
      value: (p) => (p.billYear ? p.billYear * 100 + p.billMonth! : 0),
      render: (p) =>
        p.billYear && p.billMonth ? (
          <button
            type="button"
            onClick={() => setPopupBillId(p.billId)}
            className="inline-flex items-center gap-1.5 text-primary hover:underline"
            title={t("View bill details")}
            aria-label={t("View bill details for {period}", { period: periodLabel(p.billYear, p.billMonth) })}
          >
            <ReceiptText className="size-3.5" />
            {periodLabel(p.billYear, p.billMonth)}
            {p.billNumber !== undefined && (
              <span className="font-mono text-[11px]">#{p.billNumber}</span>
            )}
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "amount",
      header: t("Amount"),
      align: "right",
      value: (p) => p.amount,
      render: (p) => (
        <span className="font-semibold">{fmtMoney(p.amount, p.currency)}</span>
      ),
    },
    {
      key: "method",
      header: t("Method"),
      value: (p) => p.method,
      render: (p) => <span className="capitalize">{t(p.method)}</span>,
    },
    {
      key: "collector",
      header: t("Collected by"),
      value: (p) => p.collectorName ?? "",
      render: (p) => (
        <span className="flex items-center gap-1.5 text-sm">
          <UserRound className="size-3.5 text-muted-foreground" />
          {p.collectorName ?? "—"}
        </span>
      ),
    },
    {
      key: "zone",
      header: t("Zone"),
      value: (p) => p.clientZone ?? "",
      render: (p) =>
        p.clientZone ? (
          <span className="flex items-center gap-1.5 text-sm">
            <MapPin className="size-3.5 text-muted-foreground" />
            {p.clientZone}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      key: "status",
      header: t("Status"),
      value: (p) => p.status,
      render: (p) => (
        <Badge data-testid="pay-status-badge" className={`border-0 ${PAYMENT_STATUS_STYLE[p.status]}`}>
          {t(p.status)}
        </Badge>
      ),
    },
    {
      key: "createdAt",
      header: t("Recorded"),
      value: (p) => p.createdAt,
      render: (p) => (
        <span className="text-muted-foreground">
          {new Date(p.createdAt).toLocaleDateString()}
        </span>
      ),
    },
    ...(canReview
      ? ([
          {
            key: "review",
            header: t("Review"),
            sortable: false,
            align: "right" as const,
            render: (p: Payment) =>
              p.status === "pending" ? (
                <div className="flex justify-end gap-1">
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await approve({ id: p._id as any });
                        toast.success(t("Collection approved"));
                      } catch (e) {
                        toast.error(friendlyError(e, t("Failed")));
                      }
                    }}
                  >
                    <Check className="size-4" /> {t("Approve")}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    title={t("Reject this pending collection")}
                    aria-label={t("Reject this pending collection")}
                    onClick={async () => {
                      try {
                        await reject({ id: p._id as any, reason: t("Rejected by admin") });
                        toast.success(t("Collection rejected"));
                      } catch (e) {
                        toast.error(friendlyError(e, t("Failed")));
                      }
                    }}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">—</span>
              ),
          },
        ] satisfies Column<Payment>[])
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <HandCoins className="size-6 text-primary" /> {t("Collections")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {canReview
              ? t("Review collected payments and approve them. Bills flip to paid automatically.")
              : t("Your submitted collections and their review status.")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canReview && selectedIds.length > 0 && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="destructive"
                  disabled={deleting || approving || selectedDeletableIds.length === 0}
                  title={selectedDeletableIds.length === 0
                    ? t("Approved collections cannot be deleted")
                    : undefined}
                >
                  <Trash2 className="mr-1.5 size-4" />
                  {deleting
                    ? t("Deleting…")
                    : t("Delete selected ({count})", { count: selectedDeletableIds.length })}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {t("Delete {count} selected collection(s)?", { count: selectedDeletableIds.length })}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("Only pending and rejected collections will be deleted. Approved collections remain in financial history. This cannot be undone.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={doDeleteSelected}
                  >
                    {t("Delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {canReview && bulkCount > 0 && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="default" disabled={approving || deleting}>
                  <CheckCheck className="mr-1.5 size-4" />
                  {approving
                    ? t("Approving…")
                    : bulkScope === "all"
                      ? t("Approve all ({count})", { count: bulkCount })
                      : bulkScope === "filtered"
                        ? t("Approve filtered ({count})", { count: bulkCount })
                        : t("Approve selected ({count})", { count: bulkCount })}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {bulkScope === "all"
                      ? t("Approve all pending collections?")
                      : t("Approve {count} selected collection(s)?", { count: bulkCount })}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("{count} pending collection(s) will be approved and the covered bills marked paid. If any pending amount exceeds a bill's remaining due, those are rejected instead. This cannot be undone in one click.", { count: bulkCount })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={doApproveBulk}>
                    {t("Approve")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      {!payments ? (
        <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
      ) : (
        <>
          {/* Totals summary — per currency, respecting the status filter */}
          {totals.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {totals.map((tt) => (
                <Card key={tt.currency} className="border shadow-sm">
                  <CardContent className="flex items-center justify-between gap-4 p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Banknote className="size-5" />
                      </div>
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                          {t("Collected total")} · {tt.currency}
                          {narrowed && (
                            <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              {t("Filtered")}
                            </span>
                          )}
                        </p>
                        <p className="text-xl font-semibold tracking-tight" data-testid="collected-total">
                          {fmtMoney(tt.total, tt.currency)}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1 text-right text-xs">
                      <p className="flex items-center justify-end gap-1.5">
                        <Clock className="size-3.5 text-amber-600" />
                        <span className="text-muted-foreground">{t("Pending")}</span>
                        <span className="font-semibold text-amber-700 dark:text-amber-400" data-testid="collected-pending">
                          {fmtMoney(tt.pending, tt.currency)}
                        </span>
                      </p>
                      <p className="flex items-center justify-end gap-1.5">
                        <BadgeCheck className="size-3.5 text-emerald-600" />
                        <span className="text-muted-foreground">{t("Approved")}</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400" data-testid="collected-approved">
                          {fmtMoney(tt.approved, tt.currency)}
                        </span>
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="rounded-2xl border bg-card p-4 shadow-sm" data-testid="collections-table">
            {canReview && pendingTotal > 0 && (
              <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Clock className="size-4 text-amber-600" />
                {t("{count} collection(s) awaiting your approval", { count: pendingTotal })}
              </p>
            )}
            <DataTable
              columns={columns}
              rows={payments ?? []}
              rowKey={(p) => p._id}
              pageSize={10}
              searchPlaceholder={t("Search client…")}
              selectable={canReview}
              onSelectionChange={setSelectedIds}
              selectionResetKey={selectionResetKey}
              onVisibleRowsChange={handleVisibleKeys}
              filters={[
                {
                  key: "collector",
                  label: t("Collector"),
                  options: collectorOptions.map((n) => ({ value: n, label: n })),
                  match: (p, v) => (p.collectorName ?? "") === v,
                },
                {
                  key: "status",
                  label: t("Status"),
                  options: [
                    { value: "pending", label: t("Pending") },
                    { value: "approved", label: t("Approved") },
                    { value: "rejected", label: t("Rejected") },
                  ],
                  match: (p, v) => p.status === v,
                },
                {
                  key: "recorded",
                  label: t("Recorded"),
                  options: [
                    { value: "today", label: t("Last 24 hours") },
                    { value: "7d", label: t("Last 7 days") },
                    { value: "30d", label: t("Last 30 days") },
                    { value: "older", label: t("Older than 30 days") },
                  ],
                  match: recordedMatch,
                },
                ...(zoneOptions.length > 0 || noZone
                  ? [
                      {
                        key: "zone",
                        label: t("Zone"),
                        options: [
                          ...zoneOptions.map((z) => ({ value: z, label: z })),
                          ...(noZone ? [{ value: "__none__", label: t("No zone") }] : []),
                        ],
                        match: (p: Payment, v: string) =>
                          v === "__none__" ? !p.clientZone : p.clientZone === v,
                      },
                    ]
                  : []),
              ]}
              emptyState={
                <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                  <HandCoins className="size-6" />
                  {t("No collections yet. Collectors can record payments from the Bills page.")}
                </span>
              }
            />
          </div>
        </>
      )}

      {/* Bill receipt/details popup — opened by clicking a bill reference above */}
      <BillPopup
        billId={popupBillId ?? undefined}
        open={popupBillId !== null}
        onOpenChange={(o) => {
          if (!o) setPopupBillId(null);
        }}
      />
    </div>
  );
}
