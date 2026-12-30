import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCallback, useMemo, useRef, useState, useEffect } from "react";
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
import { CheckCheck, Eye, Pencil, Trash2 } from "lucide-react";
import {
  isPaymentViewNarrowed,
  matchesCollectorFilter,
  recordedMatch,
  resolveBulkScope,
  totalsWithFallback,
} from "@/lib/collections-view";
import { paymentTotals, type CurrencyTotals } from "@/lib/payments";
import { exactTotalForUnfilteredQuery } from "@/lib/data-table-pagination";
import { Button } from "@/components/ui/button";
import { DirectoryMetrics } from "@/components/DirectoryMetrics";
import { Badge } from "@/components/ui/badge";
import { DataTable, type Column } from "@/components/DataTable";
import { BillPopup } from "@/components/BillPopup";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

import { type Payment } from "./collections/types";

export default function Collections() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const role = user?.role;
  const canReview =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const ownCollectorView = role === ROLES.COLLECTOR;
  const [collectionSearchInput, setCollectionSearchInput] = useState("");
  const [collectionSearch, setCollectionSearch] = useState("");
  const [tableFilters, setTableFilters] = useState<Record<string, string>>({});
  useEffect(() => {
    const timer = window.setTimeout(
      () => setCollectionSearch(collectionSearchInput.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [collectionSearchInput]);
  const handleTableFilters = useCallback((filters: Record<string, string>) => {
    setTableFilters((current) =>
      current.status === filters.status &&
      current.collector === filters.collector
        ? current
        : filters,
    );
  }, []);

  const paymentPage = usePaginatedQuery(
    api.payments.listWithBillPage,
    {
      ...(collectionSearch.length >= 2 ? { search: collectionSearch } : {}),
      ...(tableFilters.status
        ? { status: tableFilters.status as "pending" | "approved" | "rejected" }
        : {}),
      ...(tableFilters.collector
        ? { collectorId: tableFilters.collector as Id<"users"> }
        : {}),
    },
    { initialNumItems: 25 },
  );
  const payments = paymentPage.results;
  const approve = useMutation(api.payments.approve);
  const approveMany = useMutation(api.payments.approveMany);
  const reject = useMutation(api.payments.reject);
  const changeApprovedStatus = useMutation(api.payments.changeApprovedStatus);
  const removeMany = useMutation(api.payments.removeMany);

  // Bill receipt popup — opened by clicking a row's bill reference.
  const [popupBillId, setPopupBillId] = useState<string | null>(null);
  const [detailsPayment, setDetailsPayment] = useState<Payment | null>(null);
  const [statusChangePayment, setStatusChangePayment] =
    useState<Payment | null>(null);
  const [approving, setApproving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reviewingIds, setReviewingIds] = useState<Set<Id<"payments">>>(
    new Set(),
  );
  const bulkInFlightRef = useRef(false);
  const reviewingIdsRef = useRef(new Set<Id<"payments">>());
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
  const pendingCount = payments.filter(
    (p) => p.status === "pending" && p.clientStatus !== "archived",
  ).length;
  const pendingTotal = pendingCount;
  // Distinct filter options derived from live data.
  const collectorOptions =
    useQuery(api.payments.collectorOptions, canReview ? {} : "skip") ?? [];
  const zoneOptions = [
    ...new Set(
      payments
        .filter((p) => p.clientZoneAvailable)
        .map((p) => p.clientZone ?? "")
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const noZone = payments.some((p) => p.clientZoneAvailable && !p.clientZone);

  // Names and codes are joined to this bounded payment page in Convex, so the
  // screen does not subscribe to the tenant's entire client directory.
  const clientName = (payment: Payment) =>
    `${payment.clientName ?? "—"} ${payment.clientFamily ?? ""}`.trim();
  const clientCode = (payment: Payment) => payment.clientCode ?? "";

  // Rows the table currently shows (its filters + search applied), reported
  // via onVisibleRowsChange. Everything below consumes these keys directly —
  // a single source of truth, no duplicated filter/search semantics.
  const paymentsById = useMemo(
    () => new Map<string, Payment>(payments.map((p) => [p._id, p])),
    [payments],
  );
  const visibleRows = useMemo(
    () =>
      visibleReady
        ? visibleKeys
            .map((k) => paymentsById.get(k))
            .filter((row): row is Payment => row !== undefined)
        : payments,
    [visibleReady, visibleKeys, paymentsById, payments],
  );

  // Scope resolution for the bulk button: explicit selection wins, then the
  // filtered rows, then loaded rows, and only after pagination completes all
  // pending collections. Selection
  // is intersected with the visible set, so rows the user filtered out no
  // longer silently drive the bulk scope.
  const pendingRows = useMemo(
    () =>
      payments.filter(
        (p) => p.status === "pending" && p.clientStatus !== "archived",
      ),
    [payments],
  );
  const filteredPending = useMemo(
    () =>
      visibleRows.filter(
        (p) => p.status === "pending" && p.clientStatus !== "archived",
      ),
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
    () =>
      selectedIds
        .filter((id) => visibleKeySet.has(id))
        .map((id) => paymentsById.get(id))
        .filter(
          (payment): payment is Payment =>
            payment !== undefined &&
            payment.status !== "approved" &&
            payment.clientStatus !== "archived",
        )
        .map((payment) => payment._id),
    [selectedIds, visibleKeySet, paymentsById],
  );
  const narrowed = isPaymentViewNarrowed({
    visibleReady,
    visibleCount: visibleKeys.length,
    loadedCount: payments.length,
    search: collectionSearchInput,
    filters: tableFilters,
  });
  const hasMore =
    paymentPage.status === "CanLoadMore" ||
    paymentPage.status === "LoadingMore";
  const bulkScope = resolveBulkScope(
    selectedVisiblePending.length,
    narrowed,
    hasMore,
  );
  const bulkCount =
    bulkScope === "selection"
      ? selectedVisiblePending.length
      : bulkScope === "filtered"
        ? filteredPending.length
        : bulkScope === "loaded" || bulkScope === "all"
          ? pendingCount
          : 0;

  const selectedBreakdown = useMemo(() => {
    const counts = { pending: 0, approved: 0, rejected: 0 };
    for (const id of selectedIds) {
      if (!visibleKeySet.has(id)) continue;
      const status = paymentsById.get(id)?.status;
      if (
        status === "pending" ||
        status === "approved" ||
        status === "rejected"
      )
        counts[status] += 1;
    }
    return counts;
  }, [selectedIds, visibleKeySet, paymentsById]);

  const selectedTotals = useMemo(
    () =>
      paymentTotals(
        selectedVisiblePending
          .map((id) => paymentsById.get(id))
          .filter((p): p is Payment => p !== undefined),
      ),
    [selectedVisiblePending, paymentsById],
  );

  // Filtered totals are derived from loaded rows and explicitly labeled;
  // unfiltered totals come from the authoritative all-time server aggregate.
  const visibleTotals = useMemo(
    () => paymentTotals(visibleRows),
    [visibleRows],
  );
  // All-time baseline comes pre-aggregated from the server (per-currency
  // sums computed once in the query instead of on every client render, and
  // the subscription only tracks payments — not bills/users/network rows —
  // so unrelated changes don't invalidate the card).
  const allTotals = useQuery(
    api.payments.totalsByCurrency,
    canReview ? {} : "skip",
  );
  const totals = useMemo<CurrencyTotals[]>(
    () =>
      ownCollectorView || narrowed
        ? allTotals?.available && canReview
          ? totalsWithFallback(allTotals.totals, visibleTotals)
          : visibleTotals
        : allTotals?.available
          ? allTotals.totals
          : [],
    [allTotals, visibleTotals, narrowed, ownCollectorView, canReview],
  );

  const scopeRefreshing =
    collectionSearchInput.trim() !== collectionSearch ||
    paymentPage.status === "LoadingFirstPage";
  const reviewBusy = approving || deleting || reviewingIds.size > 0;

  const doApproveBulk = async () => {
    if (
      !canReview ||
      scopeRefreshing ||
      bulkInFlightRef.current ||
      reviewingIdsRef.current.size > 0
    )
      return;
    bulkInFlightRef.current = true;
    setApproving(true);
    let approved = 0;
    let rejected = 0;
    try {
      // All scopes go through the bounded approveMany (server cap 500),
      // chunked so one click always finishes the whole set — there is no
      // unbounded tenant-wide mutation anymore.
      const ids: Id<"payments">[] =
        bulkScope === "selection"
          ? selectedVisiblePending
              .map((id) => paymentsById.get(id))
              .filter((row): row is Payment => row?.status === "pending")
              .map((row) => row._id)
          : bulkScope === "filtered"
            ? filteredPending.map((p) => p._id)
            : pendingRows.map((p) => p._id);
      for (let i = 0; i < ids.length; i += 500) {
        const res = await approveMany({ ids: ids.slice(i, i + 500) });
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
                ? t(", {count} rejected (exceeded remaining due)", {
                    count: rejected,
                  })
                : "",
          }),
        );
      }
      setSelectionResetKey((k) => k + 1);
      setSelectedIds([]);
    } catch (e) {
      const message = friendlyError(e, t("Bulk approval failed"));
      toast.error(
        approved + rejected > 0
          ? t(
              "Processed {approved} approved and {rejected} rejected collection(s) before an error: {error}. Refresh the list before retrying.",
              {
                approved,
                rejected,
                error: message,
              },
            )
          : message,
      );
    } finally {
      bulkInFlightRef.current = false;
      setApproving(false);
    }
  };

  const doDeleteSelected = async () => {
    if (
      !canReview ||
      scopeRefreshing ||
      bulkInFlightRef.current ||
      reviewingIdsRef.current.size > 0 ||
      selectedDeletableIds.length === 0
    )
      return;
    bulkInFlightRef.current = true;
    setDeleting(true);
    let removed = 0;
    try {
      for (let i = 0; i < selectedDeletableIds.length; i += 100) {
        const result = await removeMany({
          ids: selectedDeletableIds.slice(i, i + 100),
        });
        removed += result.removed;
      }
      toast.success(t("Deleted {count} collection(s)", { count: removed }));
      setSelectionResetKey((key) => key + 1);
      setSelectedIds([]);
    } catch (error) {
      const message = friendlyError(error, t("Failed to delete collections"));
      toast.error(
        removed > 0
          ? t("Deleted {count} collection(s) before an error: {error}", {
              count: removed,
              error: message,
            })
          : message,
      );
    } finally {
      bulkInFlightRef.current = false;
      setDeleting(false);
    }
  };

  const reviewOne = async (payment: Payment, action: "approve" | "reject") => {
    if (
      !canReview ||
      bulkInFlightRef.current ||
      reviewingIdsRef.current.has(payment._id) ||
      payment.status !== "pending" ||
      payment.clientStatus === "archived"
    )
      return;
    reviewingIdsRef.current.add(payment._id);
    setReviewingIds(new Set(reviewingIdsRef.current));
    try {
      if (action === "approve") {
        await approve({ id: payment._id });
        toast.success(t("Collection approved"));
      } else {
        await reject({ id: payment._id, reason: t("Rejected by admin") });
        toast.success(t("Collection rejected"));
      }
    } catch (error) {
      toast.error(friendlyError(error, t("Failed")));
    } finally {
      reviewingIdsRef.current.delete(payment._id);
      setReviewingIds(new Set(reviewingIdsRef.current));
    }
  };

  const changeApproved = async (status: "pending" | "rejected") => {
    const payment = statusChangePayment;
    if (
      !canReview ||
      bulkInFlightRef.current ||
      !payment ||
      reviewingIdsRef.current.has(payment._id)
    )
      return;
    reviewingIdsRef.current.add(payment._id);
    setReviewingIds(new Set(reviewingIdsRef.current));
    try {
      await changeApprovedStatus({ id: payment._id, status });
      toast.success(
        status === "pending"
          ? t("Collection returned to pending review")
          : t("Collection rejected"),
      );
      setStatusChangePayment(null);
    } catch (error) {
      toast.error(
        friendlyError(error, t("Failed to change collection status")),
      );
    } finally {
      reviewingIdsRef.current.delete(payment._id);
      setReviewingIds(new Set(reviewingIdsRef.current));
    }
  };

  const columns: Column<Payment>[] = [
    {
      key: "client",
      header: t("Client"),
      value: (p) => clientName(p),
      render: (p) =>
        canReview ? (
          <Link
            to={`/app/clients/${p.clientId}`}
            className="font-medium text-primary hover:underline"
          >
            {clientName(p)}
          </Link>
        ) : (
          <span className="font-medium">{clientName(p)}</span>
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
            aria-label={t("View bill details for {period}", {
              period: periodLabel(p.billYear, p.billMonth),
            })}
          >
            <ReceiptText className="size-3.5" />
            {periodLabel(p.billYear, p.billMonth)}
            {p.billNumber !== undefined && (
              <span className="font-mono text-xs">#{p.billNumber}</span>
            )}
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "amount",
      header: t("Amount"),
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
        !p.clientZoneAvailable ? (
          <span className="text-xs text-muted-foreground">
            {t("Zone unavailable")}
          </span>
        ) : p.clientZone ? (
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
        <Badge
          data-testid="pay-status-badge"
          className={`border-0 ${PAYMENT_STATUS_STYLE[p.status]}`}
        >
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
            render: (p: Payment) => (
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-foreground"
                  title={t("View collection details")}
                  aria-label={t("View collection details")}
                  onClick={() => setDetailsPayment(p)}
                >
                  <Eye className="size-3.5" />
                </Button>
                {p.status === "pending" ? (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                      title={t("Approve")}
                      aria-label={t("Approve")}
                      disabled={
                        p.clientStatus === "archived" ||
                        reviewingIds.has(p._id) ||
                        approving ||
                        deleting
                      }
                      onClick={() => void reviewOne(p, "approve")}
                    >
                      <Check className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 text-destructive hover:text-destructive"
                      title={t("Reject this pending collection")}
                      aria-label={t("Reject this pending collection")}
                      disabled={
                        p.clientStatus === "archived" ||
                        reviewingIds.has(p._id) ||
                        approving ||
                        deleting
                      }
                      onClick={() => void reviewOne(p, "reject")}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </>
                ) : p.status === "approved" ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 text-primary"
                    title={t("Change status")}
                    aria-label={t("Change status")}
                    disabled={reviewBusy || p.clientStatus === "archived"}
                    onClick={() => setStatusChangePayment(p)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ] satisfies Column<Payment>[])
      : []),
  ];

  const bulkDialog = (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="default" disabled={reviewBusy || scopeRefreshing}>
          <CheckCheck className="mr-1.5 size-4" />
          {approving
            ? t("Approving…")
            : bulkScope === "all"
              ? t("Approve all ({count})", { count: bulkCount })
              : bulkScope === "filtered"
                ? t("Approve filtered ({count})", { count: bulkCount })
                : bulkScope === "loaded"
                  ? t("Approve loaded ({count})", { count: bulkCount })
                  : t("Approve selected ({count})", {
                      count: bulkCount,
                    })}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {bulkScope === "all"
              ? t("Approve all pending collections?")
              : bulkScope === "loaded"
                ? t("Approve {count} loaded pending collection(s)?", {
                    count: bulkCount,
                  })
                : bulkScope === "filtered"
                  ? t("Approve {count} filtered pending collection(s)?", {
                      count: bulkCount,
                    })
                  : t("Approve {count} selected collection(s)?", {
                      count: bulkCount,
                    })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "{count} pending collection(s) will be approved and the covered bills marked paid. If any pending amount exceeds a bill's remaining due, those are rejected instead. This cannot be undone in one click.",
              { count: bulkCount },
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={doApproveBulk}
            disabled={reviewBusy || scopeRefreshing}
          >
            {t("Approve")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const deleteDialog = (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="destructive"
          disabled={
            reviewBusy || scopeRefreshing || selectedDeletableIds.length === 0
          }
          title={
            selectedDeletableIds.length === 0
              ? t("Approved collections cannot be deleted")
              : undefined
          }
        >
          <Trash2 className="mr-1.5 size-4" />
          {deleting
            ? t("Deleting…")
            : t("Delete selected ({count})", {
                count: selectedDeletableIds.length,
              })}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("Delete {count} selected collection(s)?", {
              count: selectedDeletableIds.length,
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              "Only pending and rejected collections will be deleted. Approved collections remain in financial history. This cannot be undone.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={reviewBusy || scopeRefreshing}
            onClick={doDeleteSelected}
          >
            {t("Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <HandCoins className="size-6 text-primary" /> {t("Collections")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {canReview
              ? t(
                  "Review collected payments and approve them. Approved amounts reduce bill balances; fully covered bills are marked paid.",
                )
              : t("Your submitted collections and their review status.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {canReview &&
            bulkCount > 0 &&
            bulkScope !== "selection" &&
            bulkDialog}
        </div>
      </div>

      <>
        {/* Totals summary — per currency, respecting the status filter */}
        {allTotals?.available === false && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            {narrowed
              ? t(
                  "All-time collection totals exceed the safe history limit; filtered totals cover loaded records only.",
                )
              : t(
                  "All-time collection totals exceed the safe history limit and are unavailable.",
                )}
          </p>
        )}
        {totals.length > 0 && (
          <div className="space-y-3">
            {totals.map((tt) => (
              <div key={tt.currency} className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  <bdi>{tt.currency}</bdi> ·{" "}
                  {narrowed
                    ? t("Filtered")
                    : ownCollectorView
                      ? t("Loaded")
                      : t("All-time")}
                </p>
                <DirectoryMetrics
                  locale={lang}
                  metrics={[
                    {
                      label: t("Collected total"),
                      icon: Banknote,
                      testId: "collected-total",
                      amounts: [fmtMoney(tt.total, tt.currency)],
                    },
                    {
                      label: t("Pending"),
                      icon: Clock,
                      testId: "collected-pending",
                      amounts: [fmtMoney(tt.pending, tt.currency)],
                      tone: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
                    },
                    {
                      label: t("Approved"),
                      icon: BadgeCheck,
                      testId: "collected-approved",
                      amounts: [fmtMoney(tt.approved, tt.currency)],
                      tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                    },
                  ]}
                />
              </div>
            ))}
          </div>
        )}

        <div
          className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm [&_table]:min-w-[900px] lg:[&_table]:min-w-0"
          data-testid="collections-table"
        >
          {canReview && selectedIds.length > 0 ? (
            <div
              className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2"
              data-testid="selection-bar"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold">
                  {t("{count} selected", { count: selectedIds.length })}
                </span>
                {selectedBreakdown.pending > 0 && (
                  <Badge
                    variant="outline"
                    className={PAYMENT_STATUS_STYLE.pending}
                  >
                    {t("pending")} {selectedBreakdown.pending}
                  </Badge>
                )}
                {selectedBreakdown.rejected > 0 && (
                  <Badge
                    variant="outline"
                    className={PAYMENT_STATUS_STYLE.rejected}
                  >
                    {t("rejected")} {selectedBreakdown.rejected}
                  </Badge>
                )}
                {selectedBreakdown.approved > 0 && (
                  <Badge
                    variant="outline"
                    className={PAYMENT_STATUS_STYLE.approved}
                  >
                    {t("approved")} {selectedBreakdown.approved}
                  </Badge>
                )}
                {selectedTotals.length > 0 && (
                  <span className="text-muted-foreground">
                    {t("Pending selected")}:{" "}
                    {selectedTotals.map((x, i) => (
                      <span key={x.currency}>
                        {i > 0 ? " · " : ""}
                        <bdi className="font-medium text-foreground">
                          {fmtMoney(x.pending, x.currency)}
                        </bdi>
                      </span>
                    ))}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedDeletableIds.length > 0 && deleteDialog}
                {selectedVisiblePending.length > 0 && bulkDialog}
              </div>
            </div>
          ) : null}
          {canReview && pendingTotal > 0 && selectedIds.length === 0 && (
            <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="size-4 text-amber-600" />
              {hasMore
                ? t("{count} loaded collection(s) awaiting your approval", {
                    count: pendingTotal,
                  })
                : t("{count} collection(s) awaiting your approval", {
                    count: pendingTotal,
                  })}
            </p>
          )}
          <p className="mb-2 hidden text-xs text-muted-foreground md:block lg:hidden">
            {t("Swipe horizontally to see all columns")}
          </p>
          <DataTable
            columns={columns}
            rows={payments}
            rowKey={(p) => p._id}
            pageSize={25}
            pageSizeChoices={[25, 50, 100]}
            maxPageSize={100}
            totalRecordCount={exactTotalForUnfilteredQuery(
              allTotals?.available ? allTotals.totalRecordCount : undefined,
              allTotals?.available,
              Boolean(
                collectionSearchInput.trim() ||
                Object.values(tableFilters).some(Boolean),
              ),
            )}
            hasMoreRows={paymentPage.status === "CanLoadMore"}
            isLoadingMore={paymentPage.status === "LoadingMore"}
            isLoading={paymentPage.status === "LoadingFirstPage"}
            onLoadMore={(pageSize) => paymentPage.loadMore(pageSize)}
            serverSearch={collectionSearch.length >= 2}
            onSearchChange={setCollectionSearchInput}
            onFilteredChange={handleTableFilters}
            searchPlaceholder={t("Search client name, code or phone…")}
            selectable={canReview}
            onSelectionChange={setSelectedIds}
            selectionResetKey={selectionResetKey}
            onVisibleRowsChange={handleVisibleKeys}
            filters={[
              {
                key: "collector",
                label: t("Collector"),
                options: collectorOptions,
                match: matchesCollectorFilter,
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
                        ...(noZone
                          ? [{ value: "__none__", label: t("No zone") }]
                          : []),
                      ],
                      match: (p: Payment, v: string) =>
                        v === "__none__"
                          ? p.clientZoneAvailable && !p.clientZone
                          : p.clientZoneAvailable && p.clientZone === v,
                    },
                  ]
                : []),
            ]}
            emptyState={
              <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <HandCoins className="size-6" />
                {collectionSearch.length >= 2
                  ? t(
                      "No matching collections. Refine the client name or use their full code or phone number.",
                    )
                  : t(
                      "No collections yet. Collectors can record payments from the Bills page.",
                    )}
              </span>
            }
          />
          {paymentPage.status !== "Exhausted" ? (
            <div className="flex flex-col items-center gap-2 py-4">
              <p className="text-xs text-muted-foreground">
                {ownCollectorView
                  ? t(
                      "Your totals cover loaded records. Use Next to include older collections.",
                    )
                  : t(
                      "Zone filtering, totals, and bulk actions cover loaded records. Use Next to include older collections.",
                    )}
              </p>
            </div>
          ) : null}
        </div>
      </>

      {/* Bill receipt/details popup — opened by clicking a bill reference above */}
      <BillPopup
        billId={popupBillId ?? undefined}
        open={popupBillId !== null}
        onOpenChange={(o) => {
          if (!o) setPopupBillId(null);
        }}
      />
      <Dialog
        open={detailsPayment !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsPayment(null);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("Collection details")}</DialogTitle>
            <DialogDescription>
              {t("Review the recorded collection and its current status.")}
            </DialogDescription>
          </DialogHeader>
          {detailsPayment && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Detail
                label={t("Client")}
                value={`${clientName(detailsPayment)} · ${clientCode(detailsPayment) || "—"}`}
              />
              <Detail
                label={t("Amount")}
                value={fmtMoney(detailsPayment.amount, detailsPayment.currency)}
              />
              <Detail label={t("Status")} value={t(detailsPayment.status)} />
              <Detail label={t("Method")} value={t(detailsPayment.method)} />
              <Detail
                label={t("Collected by")}
                value={detailsPayment.collectorName ?? "—"}
              />
              <Detail
                label={t("Recorded")}
                value={new Date(detailsPayment.createdAt).toLocaleString()}
              />
              <Detail
                label={t("Zone")}
                value={detailsPayment.clientZone || t("No zone recorded")}
              />
              {detailsPayment.note && (
                <Detail label={t("Note")} value={detailsPayment.note} />
              )}
              {detailsPayment.reviewedAt && (
                <Detail
                  label={t("Last reviewed")}
                  value={new Date(detailsPayment.reviewedAt).toLocaleString()}
                />
              )}
              {detailsPayment.billYear && detailsPayment.billMonth && (
                <div className="sm:col-span-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDetailsPayment(null);
                      setPopupBillId(detailsPayment.billId);
                    }}
                  >
                    {t("View {period} bill", {
                      period: periodLabel(
                        detailsPayment.billYear,
                        detailsPayment.billMonth,
                      ),
                    })}
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={statusChangePayment !== null}
        onOpenChange={(open) => {
          if (
            !open &&
            !reviewingIds.has(
              statusChangePayment?._id ?? ("" as Id<"payments">),
            )
          )
            setStatusChangePayment(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Change approved collection status?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {statusChangePayment
                ? t(
                    "This will remove {amount} from approved collections and recalculate the bill and client balance.",
                    {
                      amount: fmtMoney(
                        statusChangePayment.amount,
                        statusChangePayment.currency,
                      ),
                    },
                  )
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={Boolean(
                statusChangePayment &&
                reviewingIds.has(statusChangePayment._id),
              )}
            >
              {t("Cancel")}
            </AlertDialogCancel>
            <Button
              variant="outline"
              disabled={
                !statusChangePayment ||
                reviewingIds.has(statusChangePayment._id)
              }
              onClick={() => void changeApproved("pending")}
            >
              {t("Move to pending")}
            </Button>
            <Button
              variant="destructive"
              disabled={
                !statusChangePayment ||
                reviewingIds.has(statusChangePayment._id)
              }
              onClick={() => void changeApproved("rejected")}
            >
              {t("Reject collection")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 break-words font-medium">{value}</p>
    </div>
  );
}
