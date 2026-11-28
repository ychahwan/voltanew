import { useQuery, useMutation, usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import { DirectoryMetrics } from "@/components/DirectoryMetrics";
import { usePeriod } from "@/hooks/use-period";
import { useAuth } from "@/hooks/use-auth";
import {
  fmtMoney,
  parseMoneyToCents,
  periodLabel,
  formatDueDate,
} from "@/lib/format";
import {
  billDisplayState,
  isBillOverdueLike,
  billFilterStatus,
  isBillAwaitingApproval,
  BILL_FILTER_STATUSES,
  BILL_DISPLAY_STATE_LABEL,
  BILL_DISPLAY_STATE_STYLE,
  OVERDUE_AGE_LABEL,
  OVERDUE_AGE_STYLE,
} from "@/lib/bill-status";
import { LIMITS } from "@/lib/limits";
import { Progress } from "@/components/ui/progress";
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
import { friendlyError } from "@/lib/auth-error";
import { cn } from "@/lib/utils";
import { clientFullName } from "@/lib/client-name";
import {
  paymentReceiptHtml,
  receiptHtml,
  printReceiptsHtml,
} from "@/lib/receipt";
import { ROLES } from "@/convex/schema";
import { useLanguage } from "@/lib/i18n";
import { billServiceTypeFromLines } from "@/lib/bill-math";
import { shouldShowBillPeriodNotice } from "@/lib/bill-period-empty-state";
import { exactTotalForUnfilteredQuery } from "@/lib/data-table-pagination";
import {
  ReceiptText,
  Sparkles,
  Banknote,
  Ban,
  Printer,
  Trash2,
  Hash,
  CalendarClock,
  Clock,
  Tv,
  Zap,
  Shuffle,
} from "lucide-react";

/** "cable" | "electricity" | "mixed" — what a bill charges for, per its lines. */
type BillKind = "tv" | "electricity" | "mixed";
const BILL_KIND_LABEL: Record<BillKind, string> = {
  tv: "Cable",
  electricity: "Electricity",
  mixed: "Mixed",
};
const billKind = (b: { lines: { key: string }[] }): BillKind =>
  billServiceTypeFromLines(b.lines);

/**
 * Status column: derived six-state model (lib/bill-status.ts) —
 * Due / Partially paid / Payment pending / Paid / Overdue / Cancelled —
 * computed from the stored status + live payment totals, so the Status
 * filter matches exactly what the user sees.
 */

const BILL_KIND_BADGE: Record<BillKind, string> = {
  tv: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  electricity:
    "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  mixed:
    "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
};

function BillKindBadge({ kind }: { kind: BillKind }) {
  const { t } = useLanguage();
  const Icon = kind === "tv" ? Tv : kind === "electricity" ? Zap : Shuffle;
  return (
    <Badge
      variant="outline"
      title={t("{kind} bill", { kind: t(BILL_KIND_LABEL[kind]) })}
      className={cn("gap-1 border-0 font-normal", BILL_KIND_BADGE[kind])}
    >
      <Icon className="size-3" />
      {t(BILL_KIND_LABEL[kind])}
    </Badge>
  );
}

type Bill = FunctionReturnType<typeof api.bills.list>["page"][number];

export default function Bills() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const role = user?.role;
  const canGenerate =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const { year, month, setMonth, setYear } = usePeriod();
  const validPeriod =
    Number.isInteger(year) &&
    year >= 1900 &&
    year <= 9999 &&
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12;
  const [billSearchInput, setBillSearchInput] = useState("");
  const [billSearch, setBillSearch] = useState("");
  const [billTableFilters, setBillTableFilters] = useState<Record<string, string>>({});
  useEffect(() => {
    const timer = window.setTimeout(() => setBillSearch(billSearchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [billSearchInput]);

  const billPage = usePaginatedQuery(
    api.bills.list,
    validPeriod
      ? {
          year,
          month,
          ...(role !== ROLES.CUSTOMER && billSearch.length >= 2
            ? { search: billSearch }
            : {}),
        }
      : "skip",
    { initialNumItems: 25 },
  );
  const bills = billPage.results;
  const clientById = useMemo(
    () =>
      new Map<Id<"clients">, NonNullable<Bill["clientInfo"]>>(
        bills.flatMap((bill) =>
          bill.clientInfo ? [[bill.clientId, bill.clientInfo] as const] : [],
        ),
      ),
    [bills],
  );
  const startGeneration = useMutation(api.bills.startGenerationJob);
  const generationJob = useQuery(
    api.bills.generationJobForPeriod,
    canGenerate && validPeriod ? { year, month } : "skip",
  );

  const collect = useMutation(api.payments.record);
  const voidBill = useMutation(api.bills.voidBill);
  const voidAll = useMutation(api.bills.voidAllForPeriod);
  const deleteBill = useMutation(api.bills.deleteBill);
  const assignNumbers = useMutation(api.billNumbers.assignMissingNumbers);
  const canNumber =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const overdueAgeing = useQuery(api.bills.overdueAgeingSummary, {});
  const numberingStatus = useQuery(
    api.billNumbers.numberingStatus,
    canNumber ? {} : "skip",
  );
  // Distinct periods that have bills — lets the user jump when the selected
  // period is empty but bills exist elsewhere (e.g. a bill #27 seen on a
  // client page lives in another month).
  const billPeriods = useQuery(api.bills.listPeriods, {});
  const billedTotals = useQuery(
    api.bills.totalsByPeriod,
    validPeriod && role && role !== ROLES.CUSTOMER ? { year, month } : "skip",
  );
  const selectedPeriodBillCount = billPeriods?.available
    ? billPeriods.periods.find(
        (period) => period.year === year && period.month === month,
      )?.count ?? 0
    : undefined;
  const exactBillCount = exactTotalForUnfilteredQuery(
    selectedPeriodBillCount,
    selectedPeriodBillCount !== undefined,
    Boolean(
      billSearchInput.trim() || Object.values(billTableFilters).some(Boolean),
    ),
  );
  const [assigning, setAssigning] = useState(false);

  const [generating, setGenerating] = useState(false);
  const generationInProgress =
    generating ||
    generationJob?.status === "queued" ||
    generationJob?.status === "processing";
  const [voidingAll, setVoidingAll] = useState(false);
  const [voidTarget, setVoidTarget] = useState<Bill | null>(null);
  const [voidingId, setVoidingId] = useState<Id<"bills"> | null>(null);
  const [deletingId, setDeletingId] = useState<Id<"bills"> | null>(null);
  const [detail, setDetail] = useState<Bill | null>(null);
  const [collectFor, setCollectFor] = useState<Bill | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectMethod, setCollectMethod] = useState<"cash" | "transfer">(
    "cash",
  );
  const [printAfterCollect, setPrintAfterCollect] = useState(true);
  const [collecting, setCollecting] = useState(false);
  // Bill status override (admin): mark paid / partially paid / reopen
  const [overrideFor, setOverrideFor] = useState<Bill | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<
    "paid" | "partial" | "open"
  >("paid");
  const [overrideAmount, setOverrideAmount] = useState("");
  const [overrideNote, setOverrideNote] = useState("");
  const [overriding, setOverriding] = useState(false);
  const [printAfterOverride, setPrintAfterOverride] = useState(true);
  // Each print request has a sequence so the same bill can be printed again
  // without synchronously clearing React state from the fetch effect.
  const [printReceiptRequest, setPrintReceiptRequest] = useState<{
    billId: Id<"bills">;
    sequence: number;
  } | null>(null);
  const printRequestSequence = useRef(0);
  const lastPrintedSequence = useRef(0);
  const requestReceiptPrint = (billId: Id<"bills">) => {
    printRequestSequence.current += 1;
    setPrintReceiptRequest({ billId, sequence: printRequestSequence.current });
  };
  const overrideReceiptData = useQuery(
    api.bills.listForPrint,
    printReceiptRequest ? { ids: [printReceiptRequest.billId] } : "skip",
  );

  // Print once per explicit request; reactive updates to the bill do not
  // unexpectedly reopen the print dialog.
  useEffect(() => {
    if (!printReceiptRequest || !overrideReceiptData) return;
    if (lastPrintedSequence.current === printReceiptRequest.sequence) return;
    const bill = overrideReceiptData.find(
      (row) => row._id === printReceiptRequest.billId,
    );
    if (!bill) return;
    lastPrintedSequence.current = printReceiptRequest.sequence;
    const html = receiptHtml(
      bill,
      bill.tenantName,
      bill.stationStatus ?? "operational",
    );
    printReceiptsHtml(html, "Bill statement");
  }, [printReceiptRequest, overrideReceiptData]);
  const override = useMutation(api.bills.overrideStatus);
  const canOverride =
    role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  // Tenant/station context for the part-payment receipt (fetched while the
  // collect dialog is open for a bill).
  const printInfo = useQuery(
    api.bills.listForPrint,
    collectFor ? { ids: [collectFor._id] } : "skip",
  );
  const printInfoSingle = printInfo?.[0];

  const clientName = (id: Id<"clients">) => clientFullName(clientById.get(id));
  const canCollect =
    role === ROLES.COLLECTOR ||
    role === ROLES.TENANT_ADMIN ||
    role === ROLES.PLATFORM_ADMIN;
  const canVoid = canGenerate;

  // Live collectable amount for the open collect dialog (component scope so
  // both the dialog body and its footer button can use it).
  const collectLive = collectFor
    ? (bills?.find((x) => x._id === collectFor._id) ?? null)
    : null;
  const collectableNow = collectLive?.paymentSummaryAvailable
    ? Math.max(
        0,
        (collectLive.dueAmount ??
          Math.max(0, collectLive.total - (collectLive.paidAmount ?? 0))) -
          (collectLive.pendingAmount ?? 0),
      )
    : 0;

  const doGenerate = async () => {
    if (!validPeriod || generationInProgress) return;
    setGenerating(true);
    try {
      const result = await startGeneration({ year, month });
      toast.success(
        t(
          result.existing
            ? "Bill generation is already running"
            : "Bill generation started",
        ),
      );
    } catch (e) {
      toast.error(friendlyError(e, t("Generation failed")));
    } finally {
      setGenerating(false);
    }
  };

  const doVoidAll = async () => {
    if (!validPeriod || voidingAll) return;
    setVoidingAll(true);
    try {
      // The server pages through the period with an index cursor (read
      // budget); loop until it reports the period drained so one click
      // always finishes the whole month.
      let voided = 0;
      let skippedWithPayments = 0;
      let skippedArchivedClients = 0;
      let cursor: string | undefined;
      let pass: "open" | "partial" | undefined;
      let complete = false;
      for (let round = 0; round < 100; round++) {
        const res = await voidAll({
          year,
          month,
          ...(cursor ? { cursor } : {}),
          ...(pass ? { pass } : {}),
        });
        voided += res.voided;
        skippedWithPayments += res.skippedWithPayments;
        skippedArchivedClients += res.skippedArchivedClients;
        if (!res.more) {
          complete = true;
          break;
        }
        cursor = res.nextCursor ?? undefined;
        pass = res.nextPass ?? undefined;
      }
      const parts: string[] = [t("{count} voided", { count: voided })];
      if (skippedWithPayments > 0) {
        parts.push(
          t("{count} kept (collections recorded)", {
            count: skippedWithPayments,
          }),
        );
      }
      if (skippedArchivedClients > 0) {
        parts.push(t("{count} kept (client archived)", { count: skippedArchivedClients }));
      }
      if (!complete) {
        toast.error(
          t(
            "Void operation paused after {count} bills. Some may remain; check this period before retrying.",
            { count: voided },
          ),
        );
        return;
      }
      toast.success(
        voided > 0
          ? t("Voided bills for {period}: {parts}", {
              period: periodLabel(year, month),
              parts: parts.join(", "),
            })
          : t("Nothing to void for {period}", {
              period: periodLabel(year, month),
            }),
      );
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to void bills")));
    } finally {
      setVoidingAll(false);
    }
  };

  const doDeleteBill = async (b: Bill) => {
    if (b.clientInfo?.status === "archived") {
      toast.error(t("Bills for archived clients cannot be changed"));
      return;
    }
    if (deletingId) return;
    setDeletingId(b._id);
    try {
      await deleteBill({ id: b._id });
      toast.success(t("Bill deleted"));
      setDetail(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to delete bill")));
    } finally {
      setDeletingId(null);
    }
  };

  const doVoidBill = async () => {
    if (!voidTarget || voidingId) return;
    if (voidTarget.clientInfo?.status === "archived") {
      toast.error(t("Bills for archived clients cannot be changed"));
      return;
    }
    setVoidingId(voidTarget._id);
    try {
      await voidBill({ id: voidTarget._id });
      toast.success(t("Bill voided"));
      setVoidTarget(null);
    } catch (error) {
      toast.error(friendlyError(error, t("Failed to void bill")));
    } finally {
      setVoidingId(null);
    }
  };

  const doCollect = async () => {
    if (!collectFor || collecting) return;
    // Live bill state — approved/pending may have changed since the dialog
    // opened. The server counts approved + pending against the total, so the
    // most that can be collected right now is due minus pending reservations.
    const live = bills.find((x) => x._id === collectFor._id);
    if (
      !live ||
      live.clientInfo?.status === "archived" ||
      !live.paymentSummaryAvailable ||
      (live.status !== "open" && live.status !== "partial")
    ) {
      toast.error(
        t(
          "Bill changed or is no longer available. Reopen collection to continue.",
        ),
      );
      return;
    }
    const due =
      live.dueAmount ?? Math.max(0, live.total - (live.paidAmount ?? 0));
    const pending = live.pendingAmount ?? 0;
    const collectable = Math.max(0, due - pending);
    let cents: number;
    try {
      cents = parseMoneyToCents(collectAmount);
    } catch {
      toast.error(t("Enter a valid amount (e.g. 12.50)"));
      return;
    }
    if (!Number.isInteger(cents) || cents <= 0) {
      toast.error(t("Amount must be greater than zero"));
      return;
    }
    if (cents > collectable) {
      toast.error(
        pending > 0
          ? t(
              "Only {collectable} can be collected now — {pending} is awaiting approval",
              {
                collectable: fmtMoney(collectable, live.currency),
                pending: fmtMoney(pending, live.currency),
              },
            )
          : t("Amount exceeds remaining due ({amount})", {
              amount: fmtMoney(collectable, live.currency),
            }),
      );
      return;
    }
    setCollecting(true);
    try {
      const paymentId = await collect({
        billId: live._id,
        amount: cents,
        method: collectMethod,
      });
      toast.success(t("Collection recorded — pending admin approval"));
      // Close the dialog BEFORE printing: window.print() blocks the renderer,
      // and freezing the dialog's exit animation swallows the animationend
      // event Radix needs to unmount it — the dialog would stay stuck open.
      setCollectFor(null);
      setCollectAmount("");
      // Optionally print a part-payment receipt for what was just received.
      // printReceiptsHtml defers past the (now started) dialog exit animation.
      if (printAfterCollect) {
        const client = clientById.get(live.clientId);
        const paidBefore = live.paidAmount ?? 0;
        const html = paymentReceiptHtml({
          paymentId,
          billId: live._id,
          year: live.year,
          month: live.month,
          currency: live.currency,
          clientName: clientFullName(client),
          clientCode: client?.code ?? "—",
          clientAddress: client
            ? [
                client.address,
                client.building && `Bldg ${client.building}`,
                client.street,
              ]
                .filter(Boolean)
                .join(" · ")
            : "—",
          tenantName: printInfoSingle?.tenantName ?? "Utility",
          stationStatus: printInfoSingle?.stationStatus ?? "operational",
          total: live.total,
          paidBefore,
          amountReceived: cents,
          remainingDue: Math.max(0, live.total - paidBefore - cents),
          method: collectMethod === "cash" ? t("Cash") : t("Transfer"),
        });
        printReceiptsHtml(html, t("Collection acknowledgement"));
      }
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to record collection")));
    } finally {
      setCollecting(false);
    }
  };

  const billColumns: Column<Bill>[] = [
    {
      key: "number",
      header: t("Bill #"),
      value: (b) => b.number ?? Infinity,
      render: (b) => (
        <button
          type="button"
          onClick={() => setDetail(b)}
          className={cn(
            "inline-flex items-center gap-1.5 font-mono text-xs font-medium hover:underline",
            b.number !== undefined ? "text-primary" : "text-muted-foreground",
          )}
          title={t("View bill")}
          aria-label={t("View bill")}
        >
          <ReceiptText className="size-3.5" />
          {b.number !== undefined ? (
            b.number
          ) : (
            <span title={t("Not numbered yet — use “Assign bill numbers”")}>
              —
            </span>
          )}
        </button>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (b) => {
        const client = b.clientInfo;
        const phone = client?.phone ?? "";
        return `${clientFullName(client)} ${phone} ${phone.replace(/\D/g, "")}`;
      },
      render: (b) => (
        <Link
          to={`/app/clients/${b.clientId}`}
          className="font-medium text-primary hover:underline"
        >
          {clientName(b.clientId)}
        </Link>
      ),
    },
    {
      key: "type",
      header: t("Type"),
      value: (b) => billKind(b),
      render: (b) => <BillKindBadge kind={billKind(b)} />,
    },
    {
      key: "dueDate",
      header: t("Due date"),
      value: (b) => b.dueDate ?? Infinity,
      render: (b) =>
        b.status === "paid" || b.status === "void" ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : (
          <span
            className={cn(
              "text-xs",
              b.paymentSummaryAvailable && isBillOverdueLike(b)
                ? "font-medium text-rose-600 dark:text-rose-400"
                : "text-muted-foreground",
            )}
          >
            {formatDueDate(b.dueDate)}
            {b.paymentSummaryAvailable &&
              isBillOverdueLike(b) &&
              ` · ${t("overdue")}`}
          </span>
        ),
    },
    {
      key: "lines",
      header: t("Lines"),
      value: (b) => b.lines.length,
      render: (b) => (
        <span className="text-muted-foreground">{b.lines.length}</span>
      ),
    },
    {
      key: "total",
      header: t("Total"),
      value: (b) => b.total,
      render: (b) => (
        <span className="font-semibold">{fmtMoney(b.total, b.currency)}</span>
      ),
    },
    {
      key: "payment",
      header: t("Paid / Due"),
      sortable: false,
      render: (b) => {
        if (!b.paymentSummaryAvailable) {
          return (
            <span className="text-xs text-muted-foreground">
              {t("Payment summary unavailable")}
            </span>
          );
        }
        const paid = b.paidAmount ?? 0;
        const pending = b.pendingAmount ?? 0;
        if (b.status === "paid") {
          return <span className="text-xs text-muted-foreground">—</span>;
        }
        return (
          <div className="w-32 space-y-1">
            {/* Fill width = paid share of the total; emerald reads as "collected". */}
            <Progress
              value={b.total > 0 ? Math.min(100, (paid / b.total) * 100) : 0}
              className="h-1.5 [&>[data-slot=progress-indicator]]:bg-emerald-500 dark:[&>[data-slot=progress-indicator]]:bg-emerald-400"
            />
            <p className="truncate text-xs leading-tight text-muted-foreground">
              {paid > 0 && (
                <span className="text-emerald-600 dark:text-emerald-300">
                  {fmtMoney(paid, b.currency)} {t("paid")}
                </span>
              )}
              {paid > 0 && pending > 0 && " · "}
              {pending > 0 && (
                <span className="text-amber-600 dark:text-amber-300">
                  {fmtMoney(pending, b.currency)} {t("pending")}
                </span>
              )}
              {paid === 0 && pending === 0 && t("No payments yet")}
            </p>
          </div>
        );
      },
    },
    {
      key: "status",
      header: t("Status"),
      value: (b) =>
        b.paymentSummaryAvailable
          ? BILL_DISPLAY_STATE_LABEL[billDisplayState(b)]
          : t("Unavailable"),
      render: (b) => {
        if (!b.paymentSummaryAvailable) {
          return (
            <Badge variant="outline">{t("Payment summary unavailable")}</Badge>
          );
        }
        const state = billDisplayState(b);
        return (
          <Badge
            className={`border-0 ${BILL_DISPLAY_STATE_STYLE[state]}`}
            data-testid="bill-status-badge"
          >
            {t(BILL_DISPLAY_STATE_LABEL[state])}
          </Badge>
        );
      },
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      render: (b) => (
        <div className="flex items-center gap-1">
          {canOverride && b.clientInfo?.status !== "archived" && b.paymentSummaryAvailable && b.status !== "void" && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-emerald-600 hover:text-emerald-700 dark:text-emerald-300"
              onClick={() => {
                setOverrideFor(b);
                setOverrideStatus(b.status === "paid" ? "open" : "paid");
                setOverrideAmount(((b.paidAmount ?? 0) / 100).toFixed(2));
                setOverrideNote("");
              }}
              title={t("Pay: full, partial, or reopen")}
              aria-label={t("Pay bill")}
            >
              <Banknote className="size-4" />
            </Button>
          )}
          {canCollect &&
            b.clientInfo?.status !== "archived" &&
            b.paymentSummaryAvailable &&
            b.total > 0 &&
            (b.status === "open" || b.status === "partial") &&
            // Hide Collect when the bill is already fully covered (approved +
            // pending >= total): nothing left to collect, approval — not
            // another collection — is what the bill is waiting on.
            (b.dueAmount ?? Math.max(0, b.total - (b.paidAmount ?? 0))) -
              (b.pendingAmount ?? 0) >
              0 && (
              <Button
                variant="secondary"
                size="sm"
                className="gap-1"
                onClick={() => {
                  setCollectFor(b);
                  // Prefill with what can actually be collected (due minus
                  // pending reservations), NOT the full total — the server
                  // rejects anything above the remaining due.
                  setCollectAmount(
                    (
                      Math.max(
                        0,
                        (b.dueAmount ?? b.total) - (b.pendingAmount ?? 0),
                      ) / 100
                    ).toFixed(2),
                  );
                }}
              >
                <Banknote className="size-3.5" /> {t("Collect")}
              </Button>
            )}
          {/* Print the bill for anything fully covered by money (approved or
              pending): already-paid bills, and collected bills whose sum
              equals the bill value even while approval is outstanding. */}
          {canCollect &&
            b.paymentSummaryAvailable &&
            (billDisplayState(b) === "paid" ||
              billDisplayState(b) === "payment_pending") && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
                data-testid="bill-print"
                onClick={() => requestReceiptPrint(b._id)}
                title={t("Print bill")}
                aria-label={t("Print bill")}
              >
                <Printer className="size-4" />
              </Button>
            )}
          {canVoid &&
            b.clientInfo?.status !== "archived" &&
            b.paymentSummaryAvailable &&
            b.status !== "void" &&
            b.status !== "paid" && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-destructive hover:text-destructive"
                onClick={() => setVoidTarget(b)}
                disabled={voidingId === b._id}
                title={t("Void bill")}
                aria-label={t("Void bill")}
              >
                <Ban className="size-4" />
              </Button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            {t("Bills")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {periodLabel(year, month)} ·{" "}
            {t("updates live as payments are approved.")}
            {overdueAgeing && overdueAgeing.count > 0 && (
              <span className="ml-1 font-medium text-rose-600 dark:text-rose-400">
                {" "}
                {t("{count} overdue bill(s)", { count: overdueAgeing.count })} (
                {overdueAgeing.currencies
                  .map((entry) => fmtMoney(entry.amount, entry.currency))
                  .join(" · ")}
                )
              </span>
            )}
            {overdueAgeing?.available === false && (
              <span className="ml-1 font-medium text-amber-700 dark:text-amber-300">
                {t(
                  "Complete the overdue summary rollup to show exact totals for the full workspace.",
                )}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={String(month)}
            onValueChange={(v) => setMonth(Number(v))}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTH_NAMES_SHORT.map((m, i) => (
                <SelectItem key={m} value={String(i + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="number"
            className="w-24"
            min={1900}
            max={9999}
            aria-label={t("Billing year")}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          />
          {canGenerate && (
            <Button
              onClick={doGenerate}
              disabled={generationInProgress || voidingAll || !validPeriod}
            >
              <Sparkles className="size-4" />
              {generationInProgress ? t("Generating…") : t("Generate bills")}
            </Button>
          )}
          {canVoid && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  disabled={voidingAll || generationInProgress || !validPeriod}
                  data-testid="void-all"
                  title={t(
                    "Void bills in this month without recorded collections",
                  )}
                >
                  <Ban className="size-4" />
                  {voidingAll ? t("Voiding…") : t("Void all")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {t("Void all bills for {period}?", {
                      period: periodLabel(year, month),
                    })}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {t(
                      "Bills without any recorded collections are voided. Bills with pending or approved collections are kept. Regenerate afterwards with Generate bills. This cannot be undone in one click.",
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={doVoidAll}
                    data-testid="void-all-confirm"
                  >
                    {t("Void all")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      {canGenerate && generationJob && (
        <p
          className="text-sm text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          {generationJob.status === "queued" ||
          generationJob.status === "processing"
            ? t(
                "Generating bills: {created} created; {skipped} existing skipped; {clients} clients checked.",
                {
                  created: generationJob.createdBills,
                  skipped: generationJob.skippedBills,
                  clients: generationJob.processedClients,
                },
              )
            : generationJob.status === "completed"
              ? t(
                  "Bill generation completed: {created} created; {skipped} existing skipped; {clients} clients checked.",
                  {
                    created: generationJob.createdBills,
                    skipped: generationJob.skippedBills,
                    clients: generationJob.processedClients,
                  },
                )
              : t(
                  "Bill generation stopped safely. Review the tenant data, then retry.",
                )}
        </p>
      )}

      {validPeriod && role && role !== ROLES.CUSTOMER && (
        <DirectoryMetrics
          locale={lang}
          metrics={[
            { label: t("Bills this period"), count: selectedPeriodBillCount, icon: ReceiptText },
            {
              label: t("Billed this period"),
              amounts: billedTotals?.available
                ? billedTotals.totals.map(({ total, currency }) => fmtMoney(total, currency))
                : undefined,
              icon: Banknote,
            },
            {
              label: t("Overdue bills · all periods"),
              count: overdueAgeing?.available ? overdueAgeing.count : undefined,
              icon: Clock,
              tone: "bg-destructive/10 text-destructive",
            },
          ]}
        />
      )}

      {overdueAgeing && overdueAgeing.count > 0 && (
        <div
          className="rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-3 dark:border-rose-900/60 dark:bg-rose-950/30"
          data-testid="overdue-ageing"
        >
          <p className="text-sm font-medium text-rose-800 dark:text-rose-200">
            {t("Overdue ageing")}
          </p>
          {overdueAgeing.currencies.map((currency) => (
            <div
              key={currency.currency}
              className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2"
            >
              <p className="text-xs text-rose-700 dark:text-rose-300">
                {t("{count} bill(s)", { count: currency.count })} ·{" "}
                {fmtMoney(currency.amount, currency.currency)} {t("due")}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {currency.buckets.map((entry) => (
                  <Badge
                    key={entry.bucket}
                    variant="outline"
                    className={cn(
                      "gap-1 border-0 font-normal",
                      OVERDUE_AGE_STYLE[entry.bucket],
                    )}
                  >
                    {t(OVERDUE_AGE_LABEL[entry.bucket])}
                    <span className="font-semibold">{entry.count}</span>
                    <span className="opacity-75">
                      {fmtMoney(entry.amount, currency.currency)}
                    </span>
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {overdueAgeing?.available === false && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {t(
            "Complete the overdue summary rollup to show exact totals for the full workspace.",
          )}
        </div>
      )}

      {canNumber &&
        numberingStatus &&
        (numberingStatus.hasMissing ||
          numberingStatus.reviewReason === "invalid_sequence") && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
            <p className="text-amber-800 dark:text-amber-200">
              <Hash className="mr-1.5 inline size-4" />
              {numberingStatus.reviewReason === "invalid_sequence"
                ? t(
                    "Bill number history or counter is invalid. An administrator must review it before numbering can continue.",
                  )
                : numberingStatus.reviewReason === "large_history"
                  ? t(
                      "Historical bill numbering requires review because this tenant has more than 500 bills. New bills are numbered automatically.",
                    )
                  : t(
                      "{count} of {total} bills have no government number yet (next: #{next}). New bills are numbered automatically.",
                      {
                        count: numberingStatus.unnumbered ?? 0,
                        total: numberingStatus.totalBills ?? 0,
                        next: numberingStatus.nextNumber ?? 0,
                      },
                    )}
            </p>
            {!numberingStatus.requiresManualReview && (
              <Button
                size="sm"
                variant="outline"
                disabled={assigning}
                onClick={async () => {
                  setAssigning(true);
                  try {
                    const res = await assignNumbers({});
                    toast.success(
                      res.assigned > 0
                        ? t("Assigned sequential numbers to {count} bill(s)", {
                            count: res.assigned,
                          })
                        : t("All bills already numbered"),
                    );
                  } catch (e) {
                    toast.error(
                      friendlyError(e, t("Failed to assign numbers")),
                    );
                  } finally {
                    setAssigning(false);
                  }
                }}
              >
                <Hash className="size-4" />
                {assigning ? t("Assigning…") : t("Assign bill numbers")}
              </Button>
            )}
          </div>
        )}

      {!validPeriod ? (
        <p className="text-sm text-destructive">
          {t("Enter a billing year from 1900 to 9999.")}
        </p>
      ) : bills.length === 0 &&
        billPage.status === "Exhausted" &&
        shouldShowBillPeriodNotice({
          searchInput: billSearchInput,
          search: billSearch,
          hasFilters: Object.values(billTableFilters).some(Boolean),
        }) &&
        billPeriods?.available &&
        billPeriods.periods.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm dark:border-sky-900 dark:bg-sky-950/40">
          <p className="text-sky-900 dark:text-sky-200">
            {t(
              "No bills in {period}. Bills exist for {count} other period(s):",
              {
                period: periodLabel(year, month),
                count: billPeriods.periods.length,
              },
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {billPeriods.periods.map((p) => (
              <button
                key={`${p.year}-${p.month}`}
                type="button"
                onClick={() => {
                  setYear(p.year);
                  setMonth(p.month);
                }}
                className="rounded-full border border-sky-300 bg-white px-3 py-1 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-900/40 dark:text-sky-300 dark:hover:bg-sky-900/70"
              >
                {periodLabel(p.year, p.month)} ({p.count})
              </button>
            ))}
          </div>
        </div>
      ) : bills.length === 0 &&
        billPage.status === "Exhausted" &&
        billPeriods?.available === false ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {t(
            "The complete billing-period list exceeds the safe history-read limit. Choose a month and year above to open a period directly.",
          )}
        </div>
      ) : (
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <DataTable
            columns={billColumns}
            rows={bills}
            rowKey={(b) => b._id}
            pageSize={25}
            maxPageSize={25}
            totalRecordCount={exactBillCount}
            hasMoreRows={billPage.status === "CanLoadMore"}
            isLoadingMore={billPage.status === "LoadingMore"}
            isLoading={billPage.status === "LoadingFirstPage"}
            onLoadMore={(pageSize) => billPage.loadMore(pageSize)}
            serverSearch={role !== ROLES.CUSTOMER && billSearch.length >= 2}
            onSearchChange={setBillSearchInput}
            onFilteredChange={setBillTableFilters}
            searchPlaceholder={t("Search client name, code or phone…")}
            filters={[
              {
                key: "type",
                label: t("Type"),
                options: (
                  [
                    { value: "tv", label: "Cable" },
                    { value: "electricity", label: "Electricity" },
                    { value: "mixed", label: "Mixed" },
                  ] as const
                ).map((o) => ({ value: o.value, label: t(o.label) })),
                match: (b, v) => billKind(b) === v,
              },
              {
                key: "overdue",
                label: t("Overdue"),
                options: [{ value: "yes", label: t("Overdue only") }],
                match: (b, v) =>
                  v === "yes" &&
                  b.paymentSummaryAvailable &&
                  isBillOverdueLike(b),
              },
              {
                key: "status",
                label: t("Status"),
                options: BILL_FILTER_STATUSES.map((s) => ({
                  value: s,
                  label: t(BILL_DISPLAY_STATE_LABEL[s]),
                })),
                match: (b, v) =>
                  b.paymentSummaryAvailable && billFilterStatus(b) === v,
              },
              {
                key: "approval",
                label: t("Approval"),
                options: [{ value: "pending", label: t("Awaiting approval") }],
                match: (b, v) =>
                  v === "pending" &&
                  b.paymentSummaryAvailable &&
                  isBillAwaitingApproval(b),
              },
              {
                key: "due",
                label: t("Due"),
                options: [{ value: "due", label: t("Due > 0") }],
                match: (b, v) =>
                  v === "due" &&
                  b.paymentSummaryAvailable &&
                  (b.dueAmount ?? Math.max(0, b.total - (b.paidAmount ?? 0))) >
                    0,
              },
            ]}
            emptyState={
              <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <ReceiptText className="size-6" />
                {billSearch.length >= 2
                  ? t("No matching bills. Refine the client name or use their full code or phone number.")
                  : t("No bills for {period}.", {
                      period: periodLabel(year, month),
                    })}
                {billSearch.length < 2 && canGenerate &&
                  " " + t("Generate them from active clients' cables and switches.")}
              </span>
            }
          />
          {bills.some((bill) => !bill.paymentSummaryAvailable) && (
            <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {t(
                "Payment totals are hidden for affected bills because their history exceeds the safe query limit. Financial actions are disabled for those bills.",
              )}
            </p>
          )}
          {billPage.status !== "Exhausted" && (
            <div className="mt-3 flex flex-col items-center gap-2">
              <p className="text-xs text-muted-foreground">
                {t(
                  "Status, type, and overdue filters apply to loaded bills. Use Next to load more bills.",
                )}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Bill detail dialog */}
      <AlertDialog
        open={!!voidTarget}
        onOpenChange={(open) => {
          if (!open && !voidingId) setVoidTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Void this bill?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {voidTarget &&
                t(
                  "Void the bill for {client} ({period}, {amount})? Bills with any recorded collection cannot be voided.",
                  {
                    client: clientName(voidTarget.clientId),
                    period: periodLabel(voidTarget.year, voidTarget.month),
                    amount: fmtMoney(voidTarget.total, voidTarget.currency),
                  },
                )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!voidingId}>
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!!voidingId}
              onClick={(event) => {
                event.preventDefault();
                void doVoidBill();
              }}
            >
              {voidingId ? t("Voiding…") : t("Void bill")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t("Bill detail")}
              {detail?.number !== undefined && (
                <span className="ml-2 font-mono text-sm text-muted-foreground">
                  #{detail.number}
                </span>
              )}
            </DialogTitle>
            <DialogDescription>
              {detail &&
                `${periodLabel(detail.year, detail.month)} · ${clientName(detail.clientId)}`}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <BillKindBadge kind={billKind(detail)} />
                {!detail.paymentSummaryAvailable && detail.status !== "void" ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Payment summary unavailable")}
                  </p>
                ) : (
                  detail.paidAmount !== undefined &&
                  detail.status !== "void" &&
                  (() => {
                    const paid = detail.paidAmount ?? 0;
                    const due =
                      detail.dueAmount ?? Math.max(0, detail.total - paid);
                    return (
                      <p className="text-xs text-muted-foreground">
                        {paid > 0 && (
                          <span className="text-emerald-600 dark:text-emerald-300">
                            {fmtMoney(paid, detail.currency)} {t("paid")}
                          </span>
                        )}
                        {paid > 0 && due > 0 && " · "}
                        {due > 0 && (
                          <span className="text-rose-600 dark:text-rose-300">
                            {fmtMoney(due, detail.currency)} {t("due")}
                          </span>
                        )}
                        {paid === 0 && due === 0 && t("No payments yet")}
                      </p>
                    );
                  })()
                )}
              </div>
              <div className="rounded-xl border border-border/60">
                {detail.lines
                  .filter((l) => l.key !== "vat")
                  .map((l) => (
                    <div
                      key={l.key}
                      className="flex items-center justify-between border-b border-border/40 px-4 py-2 text-sm last:border-0"
                    >
                      <span>{l.label}</span>
                      <span className="font-medium">
                        {fmtMoney(l.amount, detail.currency)}
                      </span>
                    </div>
                  ))}
                {(() => {
                  const vatLine = detail.lines.find((l) => l.key === "vat");
                  const net = detail.lines
                    .filter((l) => l.key !== "vat")
                    .reduce((s, l) => s + l.amount, 0);
                  return (
                    <>
                      <div className="flex items-center justify-between border-t border-border/60 bg-muted/30 px-4 py-2 text-sm">
                        <span className="text-muted-foreground">
                          {t("Subtotal")}
                        </span>
                        <span className="font-medium">
                          {fmtMoney(net, detail.currency)}
                        </span>
                      </div>
                      {vatLine && (
                        <div className="flex items-center justify-between border-t border-border/40 px-4 py-2 text-sm">
                          <span className="text-muted-foreground">
                            {vatLine.label}
                          </span>
                          <span className="font-medium">
                            {fmtMoney(vatLine.amount, detail.currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between bg-muted/50 px-4 py-2.5 text-sm font-semibold">
                        <span>{t("Total")}</span>
                        <span>{fmtMoney(detail.total, detail.currency)}</span>
                      </div>
                    </>
                  );
                })()}
              </div>
              {detail.kwh !== undefined && (
                <p className="text-xs text-muted-foreground">
                  {t("Based on {kwh} kWh consumption.", { kwh: detail.kwh })}
                </p>
              )}
              {detail.status !== "paid" && detail.status !== "void" && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5" />
                  {t("Due")} {formatDueDate(detail.dueDate)}
                  {isBillOverdueLike(detail) && (
                    <span className="font-medium text-rose-600 dark:text-rose-400">
                      · {t("overdue")}
                    </span>
                  )}
                </p>
              )}
              {canOverride && detail.clientInfo?.status !== "archived" && (
                <div className="flex items-center justify-between border-t pt-3">
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Deleting removes the bill permanently — only possible while no payments were recorded.",
                    )}
                  </p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        data-testid="delete-bill"
                      >
                        <Trash2 className="size-3.5" />
                        {t("Delete bill")}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {t("Delete this bill?")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {t(
                            "The bill for {client} ({period}, {amount}) will be removed permanently. A bill with any recorded collection must be retained.",
                            {
                              client: clientName(detail.clientId),
                              period: periodLabel(detail.year, detail.month),
                              amount: fmtMoney(detail.total, detail.currency),
                            },
                          )}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => doDeleteBill(detail)}
                          disabled={!!deletingId}
                          data-testid="delete-bill-confirm"
                        >
                          {t("Delete permanently")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Collect dialog — supports partial payments against the remaining due */}
      <Dialog
        open={!!collectFor}
        onOpenChange={(o) => !o && setCollectFor(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Record collection")}</DialogTitle>
            <DialogDescription>
              {t(
                "Partial payments are allowed — the bill stays open until fully covered. Goes to admin for approval.",
              )}
            </DialogDescription>
          </DialogHeader>
          {collectFor &&
            (() => {
              // Use the live row so approved/pending counts stay accurate while
              // the dialog is open (e.g. an admin approved a payment meanwhile).
              const live = collectLive;
              if (!live)
                return (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "Bill changed or is no longer available. Reopen collection to continue.",
                    )}
                  </p>
                );
              if (!live.paymentSummaryAvailable)
                return (
                  <p className="text-sm text-muted-foreground">
                    {t("Payment summary unavailable")}
                  </p>
                );
              const cur = live.currency;
              const paid = live.paidAmount ?? 0;
              const due = live.dueAmount ?? Math.max(0, live.total - paid);
              const pending = live.pendingAmount ?? 0;
              const collectable = Math.max(0, due - pending);
              return (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {clientName(live.clientId)} ·{" "}
                    {periodLabel(live.year, live.month)}
                  </p>
                  <div className="grid grid-cols-4 gap-2 rounded-lg border bg-muted/40 p-2.5 text-center text-xs">
                    <div>
                      <div className="font-medium">
                        {fmtMoney(live.total, cur)}
                      </div>
                      <div className="text-muted-foreground">{t("Total")}</div>
                    </div>
                    <div>
                      <div className="font-medium text-emerald-600 dark:text-emerald-300">
                        {fmtMoney(paid, cur)}
                      </div>
                      <div className="text-muted-foreground">{t("Paid")}</div>
                    </div>
                    <div>
                      <div className="font-medium text-amber-600 dark:text-amber-300">
                        {fmtMoney(due, cur)}
                      </div>
                      <div className="text-muted-foreground">{t("Due")}</div>
                    </div>
                    <div>
                      <div className="font-medium text-sky-600 dark:text-sky-300">
                        {fmtMoney(collectable, cur)}
                      </div>
                      <div className="text-muted-foreground">
                        {t("Collectable")}
                      </div>
                    </div>
                  </div>
                  {pending > 0 && (
                    <p className="text-xs text-amber-600 dark:text-amber-300">
                      {t(
                        "{pending} already pending approval — collecting more than {collectable} will be rejected.",
                        {
                          pending: fmtMoney(pending, cur),
                          collectable: fmtMoney(collectable, cur),
                        },
                      )}
                    </p>
                  )}
                  {collectable <= 0 && (
                    <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                      {t(
                        "Everything received on this bill is awaiting approval — nothing can be collected right now. Approve or reject the pending collections first (Collections page).",
                      )}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>{t("Amount received")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={collectAmount}
                        onChange={(e) => setCollectAmount(e.target.value)}
                        inputMode="decimal"
                      />
                      <button
                        type="button"
                        className="text-left text-xs text-primary hover:underline"
                        onClick={() =>
                          setCollectAmount((collectable / 100).toFixed(2))
                        }
                      >
                        {t("Pay full remaining ({amount})", {
                          amount: fmtMoney(collectable, cur),
                        })}
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      <Label>{t("Method")}</Label>
                      <Select
                        value={collectMethod}
                        onValueChange={(v) => {
                          if (v === "cash" || v === "transfer")
                            setCollectMethod(v);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cash">{t("Cash")}</SelectItem>
                          <SelectItem value="transfer">
                            {t("Transfer")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              );
            })()}
          <DialogFooter className="items-center gap-3 sm:justify-between">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={printAfterCollect}
                onChange={(e) => setPrintAfterCollect(e.target.checked)}
              />
              {t("Print collection acknowledgement")}
            </label>
            <Button
              onClick={doCollect}
              disabled={collecting || collectableNow <= 0}
            >
              {collecting ? t("Recording…") : t("Record collection")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Status override dialog (admin) — mark paid / partially paid / reopen */}
      <Dialog
        open={!!overrideFor}
        onOpenChange={(o) => !o && setOverrideFor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="size-4 text-primary" /> {t("Pay bill")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Office adjustment. Payments are reconciled automatically — the collected total lands exactly on the target you pick, real collector payments are kept, and the client's balance is recalculated.",
              )}
            </DialogDescription>
          </DialogHeader>
          {overrideFor &&
            (() => {
              const cur = overrideFor.currency;
              const paid = overrideFor.paidAmount ?? 0;
              const due = Math.max(0, overrideFor.total - paid);
              return (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {clientName(overrideFor.clientId)} ·{" "}
                    {periodLabel(overrideFor.year, overrideFor.month)} ·{" "}
                    <span className="font-medium text-foreground">
                      {fmtMoney(overrideFor.total, cur)}
                    </span>{" "}
                    {t("total, {paid} approved, {due} due", {
                      paid: fmtMoney(paid, cur),
                      due: fmtMoney(due, cur),
                    })}
                  </p>
                  <div className="space-y-1.5">
                    <Label>{t("New status")}</Label>
                    <Select
                      value={overrideStatus}
                      onValueChange={(v) => {
                        if (v === "paid" || v === "partial" || v === "open")
                          setOverrideStatus(v);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="paid">
                          {t("Paid in full")}
                        </SelectItem>
                        <SelectItem value="partial">
                          {t("Partially paid")}
                        </SelectItem>
                        <SelectItem value="open">
                          {t("Reopen (undo override)")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {overrideStatus === "partial" && (
                    <div className="space-y-1.5">
                      <Label>{t("Total collected so far")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={overrideAmount}
                        onChange={(e) => setOverrideAmount(e.target.value)}
                        inputMode="decimal"
                        placeholder="e.g. 8.00"
                      />
                      <div className="flex gap-2 text-xs">
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() =>
                            setOverrideAmount((paid / 100).toFixed(2))
                          }
                        >
                          {t("Keep approved ({amount})", {
                            amount: fmtMoney(paid, cur),
                          })}
                        </button>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">
                          {t("Remaining: {amount}", {
                            amount: fmtMoney(
                              Math.max(
                                0,
                                overrideFor.total -
                                  (parseFloat(overrideAmount) * 100 || 0),
                              ),
                              cur,
                            ),
                          })}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>{t("Note (optional)")}</Label>
                    <Input
                      maxLength={LIMITS.shortText}
                      value={overrideNote}
                      onChange={(e) => setOverrideNote(e.target.value)}
                      placeholder="e.g. settled at office"
                    />
                  </div>
                  {overrideStatus === "paid" && due > 0 && (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      {t(
                        "{amount} is still uncollected — marking paid will record an office adjustment payment of that amount.",
                        { amount: fmtMoney(due, cur) },
                      )}
                    </p>
                  )}
                </div>
              );
            })()}
          <DialogFooter className="items-center gap-3 sm:justify-between">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 accent-primary"
                checked={printAfterOverride}
                onChange={(e) => setPrintAfterOverride(e.target.checked)}
              />
              {t("Print receipt after applying")}
            </label>
            <Button
              disabled={overriding || overrideFor?.clientInfo?.status === "archived"}
              onClick={async () => {
                if (!overrideFor) return;
                setOverriding(true);
                try {
                  let collected: number | undefined;
                  if (overrideStatus === "partial") {
                    try {
                      collected = parseMoneyToCents(overrideAmount);
                    } catch {
                      toast.error(t("Enter a valid collected amount"));
                      return;
                    }
                  }
                  await override({
                    id: overrideFor._id,
                    status: overrideStatus,
                    collected,
                    note: overrideNote || undefined,
                  });
                  toast.success(
                    overrideStatus === "paid"
                      ? t("Bill marked paid")
                      : overrideStatus === "partial"
                        ? t("Bill marked partially paid")
                        : t("Bill reopened"),
                  );
                  // Print the up-to-date receipt after the override lands
                  // (listForPrint reflects the new paid/due state reactively).
                  if (printAfterOverride && overrideStatus !== "open") {
                    requestReceiptPrint(overrideFor._id);
                  }
                  setOverrideFor(null);
                } catch (e) {
                  toast.error(friendlyError(e, t("Override failed")));
                } finally {
                  setOverriding(false);
                }
              }}
            >
              {overriding ? t("Applying…") : t("Apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MONTH_NAMES_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
