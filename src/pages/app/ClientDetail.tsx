import { InternetServices } from "./network/internet-services";
import { usePaginatedQuery, useQuery, useMutation } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useParams, Link } from "react-router";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  ArrowLeft,
  BadgePercent,
  Ban,
  Banknote,
  Cable,
  Coins,
  Gauge,
  Globe,
  History,
  Link2,
  MapPin,
  Phone,
  Power,
  PowerOff,
  Printer,
  ReceiptText,
  StickyNote,
  Stamp,
  Tag,
  Tv,
  UserCircle,
  Zap,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, type Column } from "@/components/DataTable";
import { MapItemDialog } from "@/components/MapItemDialog";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { BillPopup } from "@/components/BillPopup";
import { BillVoidDialog } from "./bills/bill-void-dialog";
import {
  fmtMoney,
  parseMoneyToCents,
  MONTH_NAMES,
  formatDueDate,
} from "@/lib/format";
import { sumAmountsInCurrency } from "@/lib/billing";
import { LIMITS } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { useLanguage } from "@/lib/i18n";
import { StatusBadge } from "@/components/StatusBadge";
import { updateClientAsset } from "@/lib/client-asset-actions";
import { InternalNotesPanel } from "@/components/InternalNotesPanel";
import {
  StatusTaskPrompt,
  type StatusTaskContext,
} from "@/components/StatusTaskPrompt";

import {
  PayStateBadge,
  type BillWithState,
  type CableRow,
  type PaymentRow,
  type ReadingRow,
  type SwitchRow,
} from "./client-detail/client-detail-types";

export default function ClientDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t: tr } = useLanguage();
  const isAdmin =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const canManageNetwork =
    user?.role === ROLES.OFFICE_OPERATOR ||
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN;
  const canManageNotes =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const [tab, setTab] = useState("bills");

  const data = useQuery(api.clients.detail, id ? { id } : "skip");
  const settings = useQuery(api.settings.get, {});
  const billPages = usePaginatedQuery(
    api.bills.listForClientWithStatePage,
    data ? { clientId: data.client._id } : "skip",
    { initialNumItems: 25 },
  );
  const readingPages = usePaginatedQuery(
    api.clients.readingsPage,
    data ? { clientId: data.client._id } : "skip",
    { initialNumItems: 25 },
  );
  const paymentPages = usePaginatedQuery(
    api.clients.paymentHistoryPage,
    data ? { clientId: data.client._id } : "skip",
    { initialNumItems: 25 },
  );
  const notePages = usePaginatedQuery(
    api.notes.clientPage,
    tab === "notes" && canManageNotes && data
      ? { clientId: data.client._id }
      : "skip",
    { initialNumItems: 25 },
  );
  const settlePrevious = useMutation(api.bills.settlePrevious);
  const voidBillMutation = useMutation(api.bills.voidBill);
  const generateSingleClientBill = useMutation(api.bills.generateForPeriod);
  const overrideStatusMutation = useMutation(api.bills.overrideStatus);
  const updateClient = useMutation(api.clients.update);
  const updateCable = useMutation(api.network.updateTvCable);
  const updateSwitch = useMutation(api.network.updateSwitch);
  const addClientNote = useMutation(api.notes.addClient);
  const updateClientNote = useMutation(api.notes.updateClient);
  const deleteClientNote = useMutation(api.notes.deleteClient);
  const [notesSaving, setNotesSaving] = useState(false);
  const [mapKind, setMapKind] = useState<
    "cable" | "switch" | "internet" | null
  >(null);
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);
  // Switch details popup — opened by clicking a switch's code (not navigation).
  // Bill status override (same flow as the Bills screen): mark paid in full,
  // mark partially paid with a collected amount, or reopen.
  const [markPaidFor, setMarkPaidFor] = useState<BillWithState | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<
    "paid" | "partial" | "open"
  >("paid");
  const [overrideAmount, setOverrideAmount] = useState("");
  const [overrideNote, setOverrideNote] = useState("");
  const [markingPaid, setMarkingPaid] = useState(false);
  const [readingPhotoUrl, setReadingPhotoUrl] = useState<string | null>(null);

  const openOverrideDialog = (b: BillWithState) => {
    if (data?.client.status === "archived") return;
    setMarkPaidFor(b);
    setOverrideStatus(b.status === "paid" ? "open" : "paid");
    setOverrideAmount(((b.paidAmount ?? 0) / 100).toFixed(2));
    setOverrideNote("");
  };

  const handleOverrideStatus = async () => {
    if (!markPaidFor || data?.client.status === "archived") return;
    let collected: number | undefined;
    if (overrideStatus === "partial") {
      try {
        collected = parseMoneyToCents(overrideAmount);
      } catch {
        toast.error(tr("Enter a valid collected amount (e.g. 8.50)"));
        return;
      }
      if (!Number.isInteger(collected) || collected < 0) {
        toast.error(tr("Collected amount must be zero or more"));
        return;
      }
      if (collected >= markPaidFor.total) {
        toast.error(
          tr(
            'Collected must be less than the bill total ({total}) — use "paid in full" instead',
            { total: fmtMoney(markPaidFor.total, markPaidFor.currency) },
          ),
        );
        return;
      }
    }
    setMarkingPaid(true);
    try {
      // overrideStatus records an "Office adjustment" payment for any gap
      // automatically and recalculates the client's balance.
      await overrideStatusMutation({
        id: markPaidFor._id,
        status: overrideStatus,
        collected,
        note: overrideNote || undefined,
      });
      toast.success(
        overrideStatus === "paid"
          ? tr("Bill {num} marked paid", {
              num: markPaidFor.number ? `#${markPaidFor.number}` : "",
            })
          : overrideStatus === "partial"
            ? tr("Bill marked partially paid ({amount})", {
                amount: fmtMoney(collected ?? 0, markPaidFor.currency),
              })
            : tr("Bill reopened"),
      );
      // Open the up-to-date receipt (shows the new paid/due state) without
      // navigating.
      setPopupIds([markPaidFor._id]);
      setMarkPaidFor(null);
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to update bill")));
    } finally {
      setMarkingPaid(false);
    }
  };

  const currency = settings?.currency ?? "USD";
  const readings = readingPages.results ?? [];
  const payments = paymentPages.results ?? [];
  const [settling, setSettling] = useState(false);
  const [generatingClientBill, setGeneratingClientBill] = useState(false);
  const [popupIds, setPopupIds] = useState<string[] | null>(null);
  const [voidTarget, setVoidTarget] = useState<BillWithState | null>(null);
  const [voidingBill, setVoidingBill] = useState(false);

  const saveClientNote = async (body: string) => {
    if (!data || notesSaving) return false;
    setNotesSaving(true);
    try {
      await addClientNote({ clientId: data.client._id, body });
      toast.success(tr("Note added"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, tr("Could not save note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };
  const editClientNote = async (noteId: Id<"internalNotes">, body: string) => {
    if (!data || notesSaving) return false;
    setNotesSaving(true);
    try {
      await updateClientNote({ clientId: data.client._id, noteId, body });
      toast.success(tr("Note updated"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, tr("Could not save note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };
  const removeClientNote = async (noteId: Id<"internalNotes">) => {
    if (!data || notesSaving) return false;
    setNotesSaving(true);
    try {
      await deleteClientNote({ clientId: data.client._id, noteId });
      toast.success(tr("Note deleted"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, tr("Could not delete note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };

  if (!id || data === null) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {tr("Client not found.")}
        </p>
        <Button asChild variant="outline">
          <Link to="/app/clients">
            <ArrowLeft className="mr-2 size-4" /> {tr("Back to clients")}
          </Link>
        </Button>
      </div>
    );
  }
  if (data === undefined) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <UserCircle className="mr-2 size-5 animate-pulse" />{" "}
        {tr("Loading client…")}
      </div>
    );
  }

  const c = data.client;
  const clientArchived = c.status === "archived";

  // ── Bills tab: accumulated values + settle/print ───────────────────────────
  const rawBills = billPages.results ?? [];
  const bills = rawBills.filter((bill) => bill.status !== "void");
  const billHistoryComplete = billPages.status === "Exhausted";
  const billSummariesComplete =
    billHistoryComplete && bills.every((bill) => bill.paymentSummaryAvailable);
  const rawBillCount = rawBills.length;
  const unpaid = billSummariesComplete
    ? bills.filter((bill) => (bill.dueAmount ?? 0) > 0)
    : [];
  const unpaidDisplay = !billHistoryComplete
    ? tr("Load all bill pages to calculate open charges.")
    : !billSummariesComplete
      ? tr("Bill payment summary unavailable; totals withheld.")
      : settings === undefined
        ? tr("Loading…")
        : fmtMoney(
            sumAmountsInCurrency(
              unpaid.map((bill) => ({
                amount: bill.dueAmount ?? 0,
                currency: bill.currency,
              })),
              currency,
              settings?.usdToLbpRate ?? 89_000,
            ),
            currency,
          );
  const lastUnpaid = unpaid.length ? unpaid[unpaid.length - 1] : null;
  const canSettlePrevious = billSummariesComplete && rawBillCount <= 1_000;

  const handleSettlePrevious = async () => {
    if (!lastUnpaid || clientArchived) return;
    setSettling(true);
    try {
      const res = await settlePrevious({ billId: lastUnpaid._id });
      toast.success(tr("Settled {count} bill(s)", { count: res.count }));
      // Open the receipt popup with all settled bills — no navigation.
      setPopupIds(res.settled.map((s) => s.billId));
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to settle")));
    } finally {
      setSettling(false);
    }
  };

  const handleGenerateClientBill = async () => {
    if (!isAdmin || clientArchived || c.waived || generatingClientBill) return;
    const now = new Date();
    setGeneratingClientBill(true);
    try {
      const result = await generateSingleClientBill({
        year: now.getFullYear(),
        month: now.getMonth() + 1,
        clientIds: [c._id],
      });
      toast[result.created > 0 ? "success" : "info"](
        tr(result.created > 0 ? "Bill generated" : "No new bill was generated"),
      );
    } catch (e) {
      toast.error(friendlyError(e, tr("Generation failed")));
    } finally {
      setGeneratingClientBill(false);
    }
  };

  const handleVoidClientBill = async () => {
    if (!voidTarget || voidingBill || clientArchived) return;
    setVoidingBill(true);
    try {
      await voidBillMutation({ id: voidTarget._id });
      toast.success(tr("Bill voided"));
      setVoidTarget(null);
    } catch (e) {
      toast.error(friendlyError(e, tr("Failed to void bill")));
    } finally {
      setVoidingBill(false);
    }
  };

  const billCols: Column<BillWithState>[] = [
    {
      key: "number",
      header: tr("Bill #"),
      value: (b) => b.number ?? Infinity,
      render: (b) =>
        b.number !== undefined ? (
          <span className="font-mono text-xs">#{b.number}</span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      key: "period",
      header: tr("Period"),
      value: (b) => `${b.year}-${String(b.month).padStart(2, "0")}`,
      render: (b) => `${MONTH_NAMES[b.month - 1]} ${b.year}`,
    },
    {
      key: "total",
      header: tr("Total"),
      align: "right",
      value: (b) => b.total,
      render: (b) => fmtMoney(b.total, b.currency),
    },
    {
      key: "paid",
      header: tr("Paid"),
      align: "right",
      value: (b) => b.paidAmount ?? -1,
      render: (b) => (
        <span className="text-emerald-700 dark:text-emerald-300">
          {!b.paymentSummaryAvailable
            ? tr("Unavailable")
            : (b.paidAmount ?? 0) > 0
              ? fmtMoney(b.paidAmount ?? 0, b.currency)
              : "—"}
        </span>
      ),
    },
    {
      key: "due",
      header: tr("Due"),
      align: "right",
      value: (b) => b.dueAmount ?? -1,
      render: (b) =>
        !b.paymentSummaryAvailable ? (
          <span className="text-xs text-muted-foreground">
            {tr("Unavailable")}
          </span>
        ) : (b.dueAmount ?? 0) > 0 ? (
          <span className="font-semibold text-rose-600 dark:text-rose-400">
            {fmtMoney(b.dueAmount ?? 0, b.currency)}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "dueDate",
      header: tr("Due date"),
      value: (b) => b.dueDate ?? Infinity,
      render: (b) => {
        const overdue =
          b.status !== "paid" &&
          b.status !== "void" &&
          b.paymentSummaryAvailable &&
          (b.dueAmount ?? 0) > 0 &&
          b.dueDate !== undefined &&
          Date.now() > b.dueDate;
        return (
          <span
            className={cn(
              "text-xs",
              overdue
                ? "font-medium text-rose-600 dark:text-rose-400"
                : "text-muted-foreground",
            )}
          >
            {formatDueDate(b.dueDate)}
            {overdue && ` · ${tr("overdue")}`}
          </span>
        );
      },
    },
    {
      key: "payState",
      header: tr("State"),
      value: (b) =>
        !b.paymentSummaryAvailable
          ? "unavailable"
          : b.dueAmount === 0
            ? "paid"
            : (b.paidAmount ?? 0) > 0
              ? "partial"
              : "unpaid",
      render: (b) => <PayStateBadge b={b} />,
    },
    {
      key: "print",
      header: tr("Actions"),
      sortable: false,
      render: (b) => (
        <div className="flex items-center gap-2">
          {isAdmin &&
            !clientArchived &&
            b.paymentSummaryAvailable &&
            b.status !== "void" &&
            b.status !== "paid" && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-destructive hover:text-destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  setVoidTarget(b);
                }}
                disabled={voidingBill}
                title={tr("Void bill")}
                aria-label={tr("Void bill")}
              >
                <Ban className="size-4" />
              </Button>
            )}
          {isAdmin &&
            !clientArchived &&
            b.status !== "void" &&
            b.paymentSummaryAvailable && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openOverrideDialog(b);
                }}
                className="inline-flex items-center gap-1 text-xs text-emerald-600 hover:underline dark:text-emerald-400"
                title={
                  (b.dueAmount ?? 0) > 0
                    ? tr("Record a payment — full or partial")
                    : tr("Payment options (full, partial, or reopen)")
                }
              >
                <Banknote className="size-3.5" /> {tr("Pay")}
              </button>
            )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPopupIds([b._id]);
            }}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            title={tr("Preview & print this receipt")}
          >
            <Printer className="size-3.5" /> {tr("Receipt")}
          </button>
        </div>
      ),
    },
  ];
  const readingCols: Column<ReadingRow>[] = [
    {
      key: "period",
      header: tr("Period"),
      value: (r) => `${r.year}-${String(r.month).padStart(2, "0")}`,
      render: (r) => `${MONTH_NAMES[r.month - 1]} ${r.year}`,
    },
    {
      key: "switchCode",
      header: tr("Switch"),
      value: (r) => r.switchCode,
      render: (r) => <span className="font-mono text-xs">{r.switchCode}</span>,
    },
    {
      key: "prev",
      header: tr("Prev"),
      align: "right",
      value: (r) => r.prevValue,
      render: (r) => r.prevValue.toLocaleString(),
    },
    {
      key: "curr",
      header: tr("Current"),
      align: "right",
      value: (r) => r.currValue,
      render: (r) => r.currValue.toLocaleString(),
    },
    {
      key: "kwh",
      header: tr("kWh"),
      align: "right",
      value: (r) => r.kwh,
      render: (r) => <span className="font-semibold">{r.kwh}</span>,
    },
    {
      key: "via",
      header: tr("Source"),
      value: (r) => r.via,
      render: (r) =>
        r.via === "ai" ? (
          <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
            <Zap className="size-3.5" /> AI
          </span>
        ) : (
          <span className="text-muted-foreground">{tr("Manual")}</span>
        ),
    },
    {
      key: "photo",
      header: tr("Photo"),
      value: (r) => r.imageUrl ?? "",
      render: (r) =>
        r.via === "ai" && r.imageUrl ? (
          <button
            type="button"
            className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setReadingPhotoUrl(r.imageUrl ?? null)}
            aria-label={tr("View reading photo")}
          >
            <img
              src={r.imageUrl}
              alt={tr("Photo")}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="size-12 rounded-md border object-cover"
            />
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ];
  const toggleStatus = async (
    target:
      | { kind: "cable"; row: CableRow }
      | { kind: "switch"; row: SwitchRow },
  ) => {
    const { row } = target;
    const next = row.status === "active" ? "suspended" : "active";
    try {
      await updateClientAsset(
        target.kind === "cable"
          ? { kind: "cable", id: target.row._id }
          : { kind: "switch", id: target.row._id },
        { status: next },
        updateCable,
        updateSwitch,
      );
      toast.success(
        tr("{code} {state}", {
          code: row.code,
          state: next === "active" ? tr("enabled") : tr("disabled"),
        }),
      );
      if (user?.tenantId) {
        setTaskCtx({
          entityLabel: `${target.kind === "cable" ? tr("TV cable") : tr("Switch")} ${row.code}`,
          status: next,
          tenantId: user.tenantId,
        });
      }
    } catch (e) {
      toast.error(friendlyError(e, tr("Update failed")));
    }
  };

  const toggleWaived = async (
    target:
      | { kind: "cable"; row: CableRow }
      | { kind: "switch"; row: SwitchRow },
  ) => {
    if (clientArchived) {
      toast.error(tr("Billing waivers are unavailable for archived clients"));
      return;
    }
    const { row } = target;
    try {
      await updateClientAsset(
        target.kind === "cable"
          ? { kind: "cable", id: target.row._id }
          : { kind: "switch", id: target.row._id },
        { waived: !row.waived },
        updateCable,
        updateSwitch,
      );
      toast.success(
        !row.waived
          ? tr("{code} waived — excluded from billing", { code: row.code })
          : tr("{code} back on normal billing", { code: row.code }),
      );
    } catch (e) {
      toast.error(friendlyError(e, tr("Update failed")));
    }
  };

  const waivedBadge = (show: boolean) =>
    show ? (
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-950 dark:text-violet-300">
        <BadgePercent className="size-3" /> {tr("waived")}
      </span>
    ) : null;

  const cableCols: Column<CableRow>[] = [
    {
      key: "code",
      header: tr("Cable"),
      value: (c) => c.code,
      render: (c) => (
        <Link
          to={`/app/network/cables/${c._id}`}
          className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          title={tr("View cable details")}
        >
          <Tv className="size-3.5" /> {c.code}
        </Link>
      ),
    },
    {
      key: "price",
      header: tr("Price"),
      align: "right",
      value: (c) => c.price ?? settings?.defaultCablePrice ?? 0,
      render: (c) =>
        fmtMoney(c.price ?? settings?.defaultCablePrice ?? 0, currency),
    },
    {
      key: "status",
      header: tr("Status"),
      value: (c) => `${c.status}${c.waived ? " (waived)" : ""}`,
      render: (c) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status={c.status} />
          {waivedBadge(!!c.waived)}
        </span>
      ),
    },
    {
      key: "actions",
      header: tr("Actions"),
      sortable: false,
      render: (c) => (
        <div className="flex items-center gap-0.5">
          {canManageNetwork && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => toggleWaived({ kind: "cable", row: c })}
              disabled={clientArchived}
              className={c.waived ? "text-violet-600 dark:text-violet-300" : ""}
              title={
                c.waived
                  ? tr("Remove waiver (resume billing)")
                  : tr("Waive from billing")
              }
              aria-label={
                c.waived
                  ? tr("Remove waiver from cable {code}", { code: c.code })
                  : tr("Waive cable {code} from billing", { code: c.code })
              }
            >
              <BadgePercent className="size-3.5" />
            </Button>
          )}
          {canManageNetwork && (
            <Button
              variant="ghost"
              size="sm"
              disabled={c.status === "archived"}
              onClick={() => toggleStatus({ kind: "cable", row: c })}
              title={
                c.status === "active" ? tr("Disable cable") : tr("Enable cable")
              }
              aria-label={
                c.status === "active"
                  ? tr("Disable cable {code}", { code: c.code })
                  : tr("Enable cable {code}", { code: c.code })
              }
            >
              {c.status === "active" ? (
                <PowerOff className="size-3.5" />
              ) : (
                <Power className="size-3.5" />
              )}
            </Button>
          )}
        </div>
      ),
    },
  ];
  const switchCols: Column<SwitchRow>[] = [
    {
      key: "code",
      header: tr("Switch"),
      value: (s) => s.code,
      render: (s) => (
        <Link
          to={`/app/network/switches/${s._id}`}
          className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          title={tr("View switch details")}
          aria-label={tr("View switch {code} details", { code: s.code })}
        >
          <Zap className="size-3.5" /> {s.code}
        </Link>
      ),
    },
    { key: "type", header: tr("Type"), value: (s) => s.type },
    {
      key: "mode",
      header: tr("Billing"),
      value: (s) => s.billingMode,
      render: (s) =>
        s.billingMode === "consumption" ? tr("Per kWh") : tr("Fixed"),
    },
    {
      key: "cableCode",
      header: tr("Cable code"),
      value: (s) => s.cableCode,
      render: (s) => <span className="font-mono text-xs">{s.cableCode}</span>,
    },
    {
      key: "status",
      header: tr("Status"),
      value: (s) => `${s.status}${s.waived ? " (waived)" : ""}`,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status={s.status} />
          {waivedBadge(!!s.waived)}
        </span>
      ),
    },
    {
      key: "actions",
      header: tr("Actions"),
      sortable: false,
      render: (s) => (
        <div className="flex items-center gap-0.5">
          {canManageNetwork && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => toggleWaived({ kind: "switch", row: s })}
              disabled={clientArchived}
              className={s.waived ? "text-violet-600 dark:text-violet-300" : ""}
              title={
                s.waived
                  ? tr("Remove waiver (resume billing)")
                  : tr("Waive from billing")
              }
              aria-label={
                s.waived
                  ? tr("Remove waiver from switch {code}", { code: s.code })
                  : tr("Waive switch {code} from billing", { code: s.code })
              }
            >
              <BadgePercent className="size-3.5" />
            </Button>
          )}
          {canManageNetwork && (
            <Button
              variant="ghost"
              size="sm"
              disabled={s.status === "archived"}
              onClick={() => toggleStatus({ kind: "switch", row: s })}
              title={
                s.status === "active"
                  ? tr("Disable switch")
                  : tr("Enable switch")
              }
              aria-label={
                s.status === "active"
                  ? tr("Disable switch {code}", { code: s.code })
                  : tr("Enable switch {code}", { code: s.code })
              }
            >
              {s.status === "active" ? (
                <PowerOff className="size-3.5" />
              ) : (
                <Power className="size-3.5" />
              )}
            </Button>
          )}
        </div>
      ),
    },
  ];
  const paymentCols: Column<PaymentRow>[] = [
    {
      key: "date",
      header: tr("Date"),
      value: (p) => p.createdAt,
      render: (p) => new Date(p.createdAt).toLocaleDateString(),
    },
    {
      key: "amount",
      header: tr("Amount"),
      align: "right",
      value: (p) => p.amount,
      render: (p) => fmtMoney(p.amount, p.currency),
    },
    {
      key: "method",
      header: tr("Method"),
      value: (p) => p.method,
      render: (p) => tr(p.method),
    },
    {
      key: "status",
      header: tr("Status"),
      value: (p) => p.status,
      render: (p) => <StatusBadge status={p.status} />,
    },
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Button asChild variant="outline" size="icon" className="shrink-0">
            <Link to="/app/clients" aria-label={tr("Back to clients")}>
              <ArrowLeft className="size-4 rtl:rotate-180" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="flex min-w-0 items-center gap-2 text-2xl font-semibold tracking-tight">
                <UserCircle className="size-6 shrink-0 text-primary" />
                <span className="break-words">
                  {c.name} {c.family ?? ""}
                </span>
              </h1>
              <StatusBadge status={c.status} prominent={clientArchived} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Tag className="size-3.5" aria-hidden="true" />
              <span>{c.code}</span>
              {c.waived && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                  <BadgePercent className="size-3" /> {tr("payment waived")}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isAdmin && (
            <Button
              variant={c.waived ? "default" : "outline"}
              size="sm"
              disabled={clientArchived}
              onClick={async () => {
                if (clientArchived) {
                  toast.error(
                    tr("Billing waivers are unavailable for archived clients"),
                  );
                  return;
                }
                try {
                  await updateClient({ id: c._id, waived: !c.waived });
                  toast.success(
                    c.waived
                      ? tr("Waiver removed — billing resumes")
                      : tr("Client waived — no new bills will be generated"),
                  );
                } catch (e) {
                  toast.error(friendlyError(e, tr("Update failed")));
                }
              }}
            >
              <BadgePercent className="size-4" />
              {c.waived ? tr("Remove waiver") : tr("Waive payments")}
            </Button>
          )}
          <Card className="border-none bg-rose-50 py-2 shadow-none dark:bg-rose-950/40">
            <CardContent className="px-4 text-end tabular-nums">
              <p className="text-xs text-rose-600 dark:text-rose-300">
                {tr("Balance due")}
              </p>
              <p className="text-lg font-semibold text-rose-700 dark:text-rose-200">
                {unpaidDisplay}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="card-flat min-w-0 gap-3 rounded-xl py-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-primary" /> {tr("Address")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="wrap-anywhere">{c.address}</p>
            <p className="wrap-anywhere text-muted-foreground">
              {[c.building && `${tr("Bldg")} ${c.building}`, c.street]
                .filter(Boolean)
                .join(" · ") || "—"}
            </p>
            <p className="flex items-center gap-1.5 text-muted-foreground">
              <Phone className="size-3.5" /> {c.phone || "—"}
            </p>
            <Separator className="my-3" />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Cable className="size-3.5" />{" "}
                {tr("{count} TV cable(s)", { count: data.counts.cables })}
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Zap className="size-3.5" />{" "}
                {tr("{count} switch(es)", { count: data.counts.switches })}
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Gauge className="size-3.5" />{" "}
                {tr("{count} reading(s) loaded", { count: readings.length })}
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <ReceiptText className="size-3.5" />{" "}
                {tr("{count} active bill(s)", {
                  count:
                    billPages.status === "LoadingFirstPage"
                      ? "…"
                      : billHistoryComplete
                        ? bills.length
                        : tr("{count} loaded", { count: bills.length }),
                })}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="card-flat min-w-0 gap-3 rounded-xl py-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Phone className="size-4 text-primary" /> {tr("Portal account")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.linkedUser ? (
              <div className="space-y-1">
                <p className="font-medium">
                  {data.linkedUser.name ?? tr("Unnamed")}
                </p>
                <p className="flex items-center gap-1.5 text-muted-foreground">
                  <Phone className="size-3.5" /> {data.linkedUser.phone ?? "—"}
                </p>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-muted-foreground">
                <UserCircle className="size-4" />
                {tr("No portal account linked yet")}
              </p>
            )}
            <Separator className="my-3" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <Coins className="size-3.5" /> {tr("Open charges")}
              </span>
              <span className="font-semibold text-foreground">
                {unpaidDisplay}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="min-w-0 overflow-x-auto">
          <TabsList className="h-9 w-fit max-w-none p-1">
            <TabsTrigger value="bills" className="gap-1.5">
              <ReceiptText className="size-4" /> {tr("Bills")}
            </TabsTrigger>
            <TabsTrigger value="readings" className="gap-1.5">
              <Gauge className="size-4" /> {tr("Readings")}
            </TabsTrigger>
            <TabsTrigger value="internet" className="gap-1.5">
              <Globe className="size-4" /> {tr("Internet Cables")}
            </TabsTrigger>
            <TabsTrigger value="cables" className="gap-1.5">
              <Tv className="size-4" /> {tr("TV Cables")}
            </TabsTrigger>
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-4" /> {tr("Switches")}
            </TabsTrigger>
            <TabsTrigger value="payments" className="gap-1.5">
              <Banknote className="size-4" /> {tr("Payments")}
            </TabsTrigger>
            {canManageNotes && (
              <TabsTrigger value="notes" className="gap-1.5">
                <StickyNote className="size-4" /> {tr("Notes")}
              </TabsTrigger>
            )}
            <TabsTrigger value="history" className="gap-1.5">
              <History className="size-4" /> {tr("History")}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="bills" className="mt-4 space-y-3">
          {/* Accumulated unpaid summary + office settlement */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-amber-50/60 p-3 dark:bg-amber-950/20">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300">
                <Coins className="size-4" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {!billHistoryComplete
                    ? tr("Load all bill pages to calculate open charges.")
                    : !billSummariesComplete
                      ? tr("Bill payment summary unavailable; totals withheld.")
                      : unpaid.length === 0
                        ? tr("All bills settled — nothing outstanding")
                        : tr("{count} unpaid bill(s) accumulated", {
                            count: unpaid.length,
                          })}
                </p>
                <p className="text-lg font-semibold tracking-tight text-amber-900 dark:text-amber-200">
                  {unpaidDisplay}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {isAdmin && (
                <Button
                  onClick={handleGenerateClientBill}
                  disabled={generatingClientBill || clientArchived || c.waived}
                  size="sm"
                  variant="outline"
                >
                  <ReceiptText className="mr-1.5 size-4" />
                  {generatingClientBill
                    ? tr("Generating…")
                    : tr("Generate current bill")}
                </Button>
              )}
              {isAdmin &&
                lastUnpaid &&
                canSettlePrevious &&
                !clientArchived && (
                  <Button
                    onClick={handleSettlePrevious}
                    disabled={settling}
                    size="sm"
                  >
                    <Stamp className="mr-1.5 size-4" />
                    {settling
                      ? tr("Saving…")
                      : tr("Settle previous & print{count}", {
                          count: unpaid.length > 1 ? ` (${unpaid.length})` : "",
                        })}
                  </Button>
                )}
            </div>
          </div>
          {billHistoryComplete && !billSummariesComplete && (
            <p
              role="status"
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              {tr("Bill payment summary unavailable; totals withheld.")}
            </p>
          )}
          {billHistoryComplete && rawBillCount > 1_000 && (
            <p
              role="status"
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              {tr(
                "Office settlement is limited to 1,000 bill records for one operation.",
              )}
            </p>
          )}
          {billPages.status === "LoadingFirstPage" && (
            <p role="status" className="text-sm text-muted-foreground">
              {tr("Loading bill history…")}
            </p>
          )}
          <DataTable
            columns={billCols}
            rows={bills}
            rowKey={(b) => b._id}
            pageSize={25}
            maxPageSize={25}
            hasMoreRows={billPages.status === "CanLoadMore"}
            isLoadingMore={billPages.status === "LoadingMore"}
            onLoadMore={(pageSize) => billPages.loadMore(pageSize)}
            onRowClick={(b) => setPopupIds([b._id])}
          />
        </TabsContent>
        <TabsContent value="readings" className="mt-4">
          <DataTable
            columns={readingCols}
            rows={readings}
            rowKey={(r) => r._id}
            pageSize={25}
            maxPageSize={25}
            hasMoreRows={readingPages.status === "CanLoadMore"}
            isLoadingMore={readingPages.status === "LoadingMore"}
            onLoadMore={(pageSize) => readingPages.loadMore(pageSize)}
          />
        </TabsContent>
        <TabsContent value="internet" className="mt-4 space-y-3">
          {isAdmin && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMapKind("internet")}
              >
                <Link2 className="mr-1.5 size-4" />{" "}
                {tr("Map existing Internet cable")}
              </Button>
            </div>
          )}
          <InternetServices
            canManage={canManageNetwork}
            clientId={data.client._id}
          />
        </TabsContent>
        <TabsContent value="cables" className="mt-4 space-y-3">
          {isAdmin && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMapKind("cable")}
              >
                <Link2 className="mr-1.5 size-4" /> {tr("Map existing cable")}
              </Button>
            </div>
          )}
          <DataTable
            columns={cableCols}
            rows={data.cables}
            rowKey={(x) => x._id}
            pageSize={8}
          />
        </TabsContent>
        <TabsContent value="switches" className="mt-4 space-y-3">
          {isAdmin && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMapKind("switch")}
              >
                <Link2 className="mr-1.5 size-4" /> {tr("Map existing switch")}
              </Button>
            </div>
          )}
          <DataTable
            columns={switchCols}
            rows={data.switches}
            rowKey={(s) => s._id}
            pageSize={8}
          />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <DataTable
            columns={paymentCols}
            rows={payments}
            rowKey={(p) => p._id}
            pageSize={25}
            maxPageSize={25}
            hasMoreRows={paymentPages.status === "CanLoadMore"}
            isLoadingMore={paymentPages.status === "LoadingMore"}
            onLoadMore={(pageSize) => paymentPages.loadMore(pageSize)}
          />
        </TabsContent>
        {canManageNotes && (
          <TabsContent value="notes" className="mt-4">
            <InternalNotesPanel
              notes={notePages.results ?? []}
              isLoading={notePages.status === "LoadingFirstPage"}
              hasMore={notePages.status === "CanLoadMore"}
              isLoadingMore={notePages.status === "LoadingMore"}
              isSaving={notesSaving}
              onAdd={saveClientNote}
              onUpdate={editClientNote}
              onDelete={removeClientNote}
              onLoadMore={() => notePages.loadMore(25)}
            />
          </TabsContent>
        )}
        <TabsContent value="history" className="mt-4">
          <HistoryTimeline
            entity="clients"
            entityId={c._id}
            title={tr("Client history")}
            canClear={isAdmin}
          />
        </TabsContent>
      </Tabs>

      <Dialog
        open={readingPhotoUrl !== null}
        onOpenChange={(open) => !open && setReadingPhotoUrl(null)}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>{tr("Photo")}</DialogTitle>
            <DialogDescription>
              {tr("AI meter reading source photo")}
            </DialogDescription>
          </DialogHeader>
          {readingPhotoUrl && (
            <img
              src={readingPhotoUrl}
              alt={tr("AI meter reading source photo")}
              referrerPolicy="no-referrer"
              className="max-h-[75vh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>

      <StatusTaskPrompt
        ctx={taskCtx}
        onOpenChange={(open) => {
          if (!open) setTaskCtx(null);
        }}
      />

      <BillVoidDialog
        target={voidTarget}
        pending={voidingBill}
        clientName={[c.name, c.family].filter(Boolean).join(" ")}
        onClose={() => setVoidTarget(null)}
        onConfirm={handleVoidClientBill}
      />

      {/* Switch details popup — opened by clicking a switch's code above */}

      {/* Bill status override — same capabilities as the Bills screen */}
      <Dialog
        open={!!markPaidFor}
        onOpenChange={(o) => !o && setMarkPaidFor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="size-4 text-primary" /> {tr("Pay bill")}
            </DialogTitle>
            <DialogDescription>
              {tr(
                "Office adjustment. Records an office adjustment payment for any gap, recalculates the client's balance, and logs the change.",
              )}
            </DialogDescription>
          </DialogHeader>
          {markPaidFor &&
            (() => {
              const cur = markPaidFor.currency;
              const paid = markPaidFor.paidAmount ?? 0;
              const due =
                markPaidFor.dueAmount ?? Math.max(0, markPaidFor.total - paid);
              return (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {markPaidFor.number
                      ? `${tr("Bill")} #${markPaidFor.number} · `
                      : ""}
                    {MONTH_NAMES[markPaidFor.month - 1]} {markPaidFor.year} ·{" "}
                    <span className="font-medium text-foreground">
                      {fmtMoney(markPaidFor.total, cur)}
                    </span>{" "}
                    {tr("total, {paid} approved, {due} due", {
                      paid: fmtMoney(paid, cur),
                      due: fmtMoney(due, cur),
                    })}
                  </p>
                  <div className="space-y-1.5">
                    <Label>{tr("New status")}</Label>
                    <Select
                      value={overrideStatus}
                      onValueChange={(v) =>
                        setOverrideStatus(v as typeof overrideStatus)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="paid">
                          {tr("Pay in full")}
                        </SelectItem>
                        <SelectItem value="partial">
                          {tr("Partially paid")}
                        </SelectItem>
                        <SelectItem value="open">
                          {tr("Reopen (undo payment)")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {overrideStatus === "partial" && (
                    <div className="space-y-1.5">
                      <Label>{tr("Total collected so far")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={overrideAmount}
                        onChange={(e) => setOverrideAmount(e.target.value)}
                        inputMode="decimal"
                        placeholder="e.g. 8.00"
                      />
                      <div className="flex flex-wrap gap-2 text-xs">
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() =>
                            setOverrideAmount((paid / 100).toFixed(2))
                          }
                        >
                          {tr("Keep approved ({amount})", {
                            amount: fmtMoney(paid, cur),
                          })}
                        </button>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground">
                          {tr("Remaining: {amount}", {
                            amount: fmtMoney(
                              Math.max(
                                0,
                                markPaidFor.total -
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
                    <Label>{tr("Note (optional)")}</Label>
                    <Input
                      maxLength={LIMITS.shortText}
                      value={overrideNote}
                      onChange={(e) => setOverrideNote(e.target.value)}
                      placeholder="e.g. settled at office"
                    />
                  </div>
                  {overrideStatus === "paid" && due > 0 && (
                    <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      {tr(
                        "{amount} is still uncollected — marking paid will record an office adjustment payment of the gap.",
                        { amount: fmtMoney(due, cur) },
                      )}
                    </p>
                  )}
                  {overrideStatus === "open" &&
                    markPaidFor.status === "paid" && (
                      <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                        {tr(
                          "Reopening rejects the office-created payments on this bill (office adjustments and office settlements) and sets it back to open. Real collector payments are kept.",
                        )}
                      </p>
                    )}
                </div>
              );
            })()}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setMarkPaidFor(null)}
              disabled={markingPaid}
            >
              {tr("Cancel")}
            </Button>
            <Button onClick={handleOverrideStatus} disabled={markingPaid}>
              {markingPaid ? tr("Applying…") : tr("Apply & show receipt")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bill receipt popup — preview & print without leaving the page */}
      <BillPopup
        ids={popupIds ?? undefined}
        open={popupIds !== null}
        onOpenChange={(o) => {
          if (!o) setPopupIds(null);
        }}
      />

      {/* Map an existing cable/switch to this client */}
      <MapItemDialog
        kind={mapKind}
        clientId={c._id}
        clientName={`${c.name} ${c.family ?? ""}`.trim()}
        open={mapKind !== null}
        onOpenChange={(o) => {
          if (!o) setMapKind(null);
        }}
        onDone={() => setMapKind(null)}
      />
    </div>
  );
}
