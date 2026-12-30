import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router";
import { toast } from "sonner";
import {
  BadgePercent,
  CalendarClock,
  Globe,
  History,
  Link2,
  Pencil,
  Trash2,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import {
  StatusTaskPrompt,
  type StatusTaskContext,
} from "@/components/StatusTaskPrompt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { friendlyError } from "@/lib/auth-error";
import {
  exactTotalForUnfilteredQuery,
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";
import { fmtMoney, parseMoneyToCents } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import {
  ASSET_STATUSES,
  CABLE_STATUS_STYLE,
  isAssetStatus,
  type AssetStatus,
} from "./network-types";

type InternetCableRow = FunctionReturnType<
  typeof api.internet.cables
>["page"][number];

const EMPTY_INTERNET_CABLES: InternetCableRow[] = [];

export function InternetPlans() {
  const { t } = useLanguage();
  const plans = useQuery(api.internet.plans, {});
  const create = useMutation(api.internet.createPlan);
  const retire = useMutation(api.internet.retirePlan);
  const [name, setName] = useState("");
  const [gb, setGb] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<"USD" | "LBP">("USD");
  const [saving, setSaving] = useState(false);
  return (
    <Card className="card-layered rounded-2xl">
      <CardHeader>
        <CardTitle className="text-base">{t("Internet plans")}</CardTitle>
        <CardDescription>
          {t(
            "Create a new plan for a different price. Existing cables retain their assigned plan.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="flex flex-wrap gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setSaving(true);
            try {
              await create({
                name,
                allowanceGb: Number(gb),
                monthlyPrice: parseMoneyToCents(price),
                currency,
              });
              setName("");
              setGb("");
              setPrice("");
              toast.success(t("Plan created"));
            } catch (error) {
              toast.error(friendlyError(error, t("Unable to create plan")));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Input
            className="w-full sm:w-48"
            aria-label={t("Plan name")}
            placeholder={t("Plan name")}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            className="w-full sm:w-36"
            aria-label={t("Included GB")}
            placeholder={t("Included GB")}
            type="number"
            min="1"
            step="1"
            required
            value={gb}
            onChange={(event) => setGb(event.target.value)}
          />
          <Input
            className="w-full sm:w-48"
            aria-label={t("Monthly price")}
            placeholder={t("Monthly price ({currency})", { currency })}
            required
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
          <Select value={currency} onValueChange={(value) => {
            if (value === "USD" || value === "LBP") setCurrency(value);
          }}>
            <SelectTrigger className="w-full sm:w-28" aria-label={t("Plan currency")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD</SelectItem>
              <SelectItem value="LBP">LBP</SelectItem>
            </SelectContent>
          </Select>
          <Button type="submit" disabled={saving}>
            {t("Add plan")}
          </Button>
        </form>
        {plans === undefined ? (
          <p className="text-sm text-muted-foreground">{t("Loading plans…")}</p>
        ) : plans.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
            {t("No Internet plans.")}
          </p>
        ) : (
          <div className="space-y-2">
            {plans.map((plan) => (
              <div
                key={plan._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-2.5 text-sm"
              >
                <span className="min-w-0 break-words">
                  <span className="font-medium">{plan.name}</span> ·{" "}
                  {plan.allowanceGb} GB ·{" "}
                  {t("{price}/month", {
                    price: fmtMoney(
                      plan.monthlyPrice,
                      plan.currency ?? "USD",
                    ),
                  })}
                </span>
                {plan.retired ? (
                  <Badge variant="secondary">{t("Retired")}</Badge>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        await retire({ id: plan._id });
                      } catch {
                        toast.error(t("Unable to retire plan"));
                      }
                    }}
                  >
                    {t("Retire")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function InternetServices({
  canManage,
  open = false,
  onOpenChange = () => {},
  clientId,
  cabinetId,
  totalRecordCount,
}: {
  canManage: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  clientId?: Id<"clients">;
  cabinetId?: Id<"cabinets">;
  totalRecordCount?: number;
}) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const isScoped = Boolean(clientId || cabinetId);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [pageSize, setPageSize] = useState(25);
  const [cursorState, setCursorState] = useState<CursorPageState>({
    queryKey: "",
    cursors: [null],
    pageIndex: 0,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const statusFilter = ASSET_STATUSES.find(
    (status) => status === filters.status,
  );
  const queryKey = JSON.stringify([
    clientId ?? "",
    cabinetId ?? "",
    search,
    statusFilter ?? "",
    pageSize,
  ]);
  const activeCursor = getCursorPageState(cursorState, queryKey);

  const cablePage = useQuery(api.internet.cables, {
    ...(clientId ? { clientId } : {}),
    ...(cabinetId ? { cabinetId } : {}),
    ...(search.length >= 2 ? { search } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    paginationOpts: {
      cursor: activeCursor.cursors[activeCursor.pageIndex] ?? null,
      numItems: pageSize,
    },
  });
  const cables = cablePage?.page ?? EMPTY_INTERNET_CABLES;

  const [chosenClient, setChosenClient] = useState<
    Id<"clients"> | "" | undefined
  >();
  const [chosenCabinet, setChosenCabinet] = useState<
    Id<"cabinets"> | "" | undefined
  >();
  const [chosenPlan, setChosenPlan] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [activationInput, setActivationInput] = useState("");
  const selectedClient = chosenClient ?? clientId ?? "";
  const selectedCabinet = chosenCabinet ?? cabinetId ?? "";

  const [editCable, setEditCable] = useState<InternetCableRow | null>(null);
  const [editActivation, setEditActivation] = useState("");
  const [editStatus, setEditStatus] = useState<AssetStatus>("active");

  const [planCable, setPlanCable] = useState<InternetCableRow | null>(null);
  const [nextPlanId, setNextPlanId] = useState("");
  const [effectiveMonth, setEffectiveMonth] = useState("");

  const [remap, setRemap] = useState<InternetCableRow | null>(null);
  const [remapClientId, setRemapClientId] = useState<Id<"clients"> | "">("");

  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);

  const plans = useQuery(api.internet.plans, {});

  const [clientSearch, setClientSearch] = useState("");
  const [cabinetSearch, setCabinetSearch] = useState("");
  const selectedClientIds = [selectedClient, remapClientId].filter(
    (id): id is Id<"clients"> => id !== "",
  );
  const clients = useQuery(
    api.network.searchClientOptions,
    canManage
      ? { q: clientSearch, selectedIds: selectedClientIds }
      : "skip",
  );
  const cabinets = useQuery(
    api.network.searchCabinetOptions,
    canManage
      ? {
          q: cabinetSearch,
          kind: "internet",
          selectedIds: selectedCabinet ? [selectedCabinet] : [],
        }
      : "skip",
  );

  const create = useMutation(api.internet.createCable);
  const update = useMutation(api.internet.updateCable);
  const remove = useMutation(api.internet.removeCable);
  const reassign = useMutation(api.internet.reassignPlan);
  const [saving, setSaving] = useState(false);

  const clientNameFor = (id: string) => {
    const match = clients?.find((row) => row._id === id);
    return match ? `${match.name} ${match.family ?? ""}`.trim() : id;
  };

  function closeCreation() {
    setChosenClient(undefined);
    setChosenCabinet(undefined);
    setChosenPlan("");
    setCodeInput("");
    setActivationInput("");
    setClientSearch("");
    setCabinetSearch("");
    onOpenChange(false);
  }

  function openEdit(row: InternetCableRow) {
    setEditCable(row);
    setEditActivation(row.activationDate);
    setEditStatus(row.status);
  }

  function openPlanChange(row: InternetCableRow) {
    setPlanCable(row);
    setNextPlanId("");
    setEffectiveMonth("");
  }

  const setWaived = async (row: InternetCableRow, waived: boolean) => {
    try {
      await update({ id: row._id, waived });
      toast.success(
        waived
          ? t("{code} waived — excluded from billing", { code: row.code })
          : t("{code} back on normal billing", { code: row.code }),
      );
    } catch (error) {
      toast.error(friendlyError(error, t("Update failed")));
    }
  };

  const columns: Column<InternetCableRow>[] = [
    {
      key: "code",
      header: t("Code"),
      value: (cable) => cable.code,
      render: (cable) => (
        <Link
          to={`/app/network/internet/${cable._id}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
          title={t("View cable details")}
        >
          <Globe className="size-3.5 shrink-0" /> {cable.code}
        </Link>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (cable) => cable.clientName,
      render: (cable) => (
        <Link
          to={`/app/clients/${cable.clientId}`}
          className="text-primary hover:underline"
        >
          {cable.clientName}
        </Link>
      ),
    },
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (cable) => cable.cabinetCode,
      render: (cable) => (
        <Link
          to={`/app/cabinets/${cable.cabinetId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          title={t("Open cabinet details")}
        >
          <Globe className="size-3.5 shrink-0" /> {cable.cabinetCode}
        </Link>
      ),
    },
    {
      key: "plan",
      header: t("Plan"),
      value: (cable) => cable.planName,
      render: (cable) => (
        <div className="max-w-[190px] min-w-0">
          <span className="block truncate" title={cable.planName}>
            {cable.planName}
          </span>
          {cable.planAssignments && cable.planAssignments.length > 0 && (
            <span
              className="block truncate text-xs text-muted-foreground"
              title={cable.planAssignments
                .map(
                  (entry) =>
                    `${entry.effectiveMonth}: ${
                      plans?.find((plan) => plan._id === entry.planId)?.name ??
                      t("Unavailable")
                    }`,
                )
                .join(" · ")}
            >
              {cable.planAssignments
                .map(
                  (entry) =>
                    `${entry.effectiveMonth}: ${
                      plans?.find((plan) => plan._id === entry.planId)?.name ??
                      t("Unavailable")
                    }`,
                )
                .join(" · ")}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "monthlyPrice",
      header: t("Price"),
      value: (cable) => cable.monthlyPrice,
      render: (cable) => (
        <div className="min-w-0">
          <span>{fmtMoney(cable.monthlyPrice, cable.priceCurrency)}</span>
          <span className="block text-xs text-muted-foreground">
            {cable.activationDate}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: t("Status"),
      value: (cable) => cable.status,
      render: (cable) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Badge className={`border-0 ${CABLE_STATUS_STYLE[cable.status]}`}>
            {t(cable.status)}
          </Badge>
          {cable.waived && (
            <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
              <BadgePercent className="size-3" /> {t("waived")}
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      align: "right",
      render: (cable) => (
        <div className="flex justify-end gap-0">
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-primary hover:text-primary/80"
              onClick={() => openEdit(cable)}
              title={t("Edit cable")}
              aria-label={t("Edit cable")}
            >
              <Pencil className="size-4" />
            </Button>
          )}
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-foreground"
              onClick={() => openPlanChange(cable)}
              disabled={cable.status === "archived"}
              title={t("Change plan")}
              aria-label={t("Change plan")}
            >
              <CalendarClock className="size-4" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            asChild
            title={t("History")}
            aria-label={t("View cable history")}
          >
            <Link to={`/app/network/internet/${cable._id}?tab=history`}>
              <History className="size-4" />
            </Link>
          </Button>
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setRemap(cable);
                setRemapClientId("");
              }}
              title={t("Move to another client")}
              aria-label={t("Move cable to another client")}
            >
              <Link2 className="size-4" />
            </Button>
          )}
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className={
                cable.waived
                  ? "size-8 text-violet-600 dark:text-violet-300"
                  : "size-8 text-muted-foreground hover:text-foreground"
              }
              onClick={() => setWaived(cable, !cable.waived)}
              disabled={cable.clientStatus === "archived"}
              title={
                cable.waived
                  ? t("Remove waiver (resume billing)")
                  : t("Waive from billing")
              }
              aria-label={
                cable.waived
                  ? t("Remove waiver from cable")
                  : t("Waive cable from billing")
              }
            >
              <BadgePercent className="size-4" />
            </Button>
          )}
          {canManage && (
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-destructive hover:text-destructive"
              onClick={async () => {
                try {
                  await remove({ id: cable._id });
                  toast.success(t("Cable removed"));
                } catch (error) {
                  toast.error(friendlyError(error, t("Failed")));
                }
              }}
              title={t("Delete cable")}
              aria-label={t("Delete cable")}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="rounded-2xl border bg-card p-4 shadow-sm">
      {canManage && (
        <Dialog
          open={open}
          onOpenChange={(value) => {
            if (value) onOpenChange(true);
            else closeCreation();
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("New Internet cable")}</DialogTitle>
              <DialogDescription>
                {t(
                  "Assign an Internet connection and monthly plan to a client.",
                )}
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                const client = clients?.find(
                  (row) => row._id === selectedClient,
                );
                const cabinet = cabinets?.find(
                  (row) => row._id === selectedCabinet,
                );
                const plan = plans?.find((row) => row._id === chosenPlan);
                if (!client || !cabinet || !plan) {
                  toast.error(t("Select a client, cabinet and plan"));
                  return;
                }
                setSaving(true);
                try {
                  await create({
                    clientId: client._id,
                    cabinetId: cabinet._id,
                    planId: plan._id,
                    code: codeInput,
                    activationDate: activationInput,
                  });
                  toast.success(t("Internet cable created"));
                  closeCreation();
                } catch (error) {
                  toast.error(
                    friendlyError(error, t("Unable to create cable")),
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              <div className="space-y-1.5">
                <Label>{t("Client")}</Label>
                <SearchCombobox
                  value={selectedClient}
                  onValueChange={(value) =>
                    setChosenClient(
                      clients?.find((client) => client._id === value)?._id ??
                        "",
                    )
                  }
                  searchValue={clientSearch}
                  onSearchValueChange={setClientSearch}
                  disabled={!!clientId || saving}
                  options={(clients ?? []).map((client) => ({
                    value: client._id,
                    label: `${client.name} ${client.family ?? ""} (${client.code})`,
                  }))}
                  placeholder={t("Select client…")}
                  searchPlaceholder={t("Search client name or code…")}
                  emptyText={
                    clientSearch.trim().length < 2
                      ? t("Type at least 2 characters to search.")
                      : t("No clients found.")
                  }
                  triggerButtonProps={{ "aria-label": t("Client") }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Internet cabinet")}</Label>
                <SearchCombobox
                  value={selectedCabinet}
                  onValueChange={(value) =>
                    setChosenCabinet(
                      cabinets?.find((cabinet) => cabinet._id === value)?._id ??
                        "",
                    )
                  }
                  searchValue={cabinetSearch}
                  onSearchValueChange={setCabinetSearch}
                  disabled={!!cabinetId || saving}
                  options={(cabinets ?? []).map((cabinet) => ({
                    value: cabinet._id,
                    label: `${cabinet.name} (${cabinet.code})`,
                  }))}
                  placeholder={t("Select cabinet…")}
                  searchPlaceholder={t("Search cabinet code…")}
                  emptyText={
                    cabinetSearch.trim().length < 2
                      ? t("Type at least 2 characters to search.")
                      : t("No cabinets found.")
                  }
                  triggerButtonProps={{
                    "aria-label": t("Internet cabinet"),
                  }}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="internet-cable-code">{t("Cable code")}</Label>
                  <Input
                    id="internet-cable-code"
                    name="code"
                    required
                    maxLength={100}
                    placeholder="NET-010"
                    value={codeInput}
                    onChange={(event) => setCodeInput(event.target.value)}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label>{t("Plan")}</Label>
                  <Select
                    value={chosenPlan}
                    onValueChange={setChosenPlan}
                    disabled={saving}
                  >
                    <SelectTrigger className="w-full" aria-label={t("Plan")}>
                      <SelectValue placeholder={t("Select plan…")} />
                    </SelectTrigger>
                    <SelectContent>
                      {plans
                        ?.filter((plan) => !plan.retired)
                        .map((plan) => (
                          <SelectItem key={plan._id} value={plan._id}>
                            {plan.name} · {plan.allowanceGb} GB ·{" "}
                            {fmtMoney(plan.monthlyPrice, plan.currency ?? "USD")}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="internet-cable-activation">
                  {t("Activation date")}
                </Label>
                <Input
                  id="internet-cable-activation"
                  name="activation"
                  type="date"
                  required
                  value={activationInput}
                  onChange={(event) => setActivationInput(event.target.value)}
                />
              </div>
              <DialogFooter>
                <Button
                  type="submit"
                  disabled={
                    saving ||
                    !selectedClient ||
                    !selectedCabinet ||
                    !chosenPlan ||
                    !codeInput.trim() ||
                    !activationInput
                  }
                >
                  {saving ? t("Saving…") : t("Create Internet cable")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {canManage && (
        <Dialog
          open={editCable !== null}
          onOpenChange={(value) => {
            if (!value) setEditCable(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t("Edit Internet cable")} {editCable?.code ?? ""}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-internet-activation">
                  {t("Activation date")}
                </Label>
                <Input
                  id="edit-internet-activation"
                  type="date"
                  required
                  value={editActivation}
                  onChange={(event) => setEditActivation(event.target.value)}
                />
                <p className="text-sm text-muted-foreground">
                  {t(
                    "Fixed monthly fees include the activation day.",
                  )}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>{t("Status")}</Label>
                <Select
                  value={editStatus}
                  disabled={editCable?.status === "archived"}
                  onValueChange={(value) => {
                    if (isAssetStatus(value)) setEditStatus(value);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">{t("active")}</SelectItem>
                    <SelectItem value="suspended">{t("suspended")}</SelectItem>
                    <SelectItem value="archived">{t("archived")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button
                disabled={saving || !editCable || !editActivation}
                onClick={async () => {
                  if (!editCable) return;
                  setSaving(true);
                  try {
                    await update({
                      id: editCable._id,
                      activationDate: editActivation,
                      status: editStatus,
                    });
                    toast.success(t("Cable updated"));
                    if (editStatus !== editCable.status && user?.tenantId) {
                      setTaskCtx({
                        entityLabel: `${t("Internet cable")} ${editCable.code}`,
                        status: editStatus,
                        zone: editCable.cabinetZone,
                        tenantId: user.tenantId,
                      });
                    }
                    setEditCable(null);
                  } catch (error) {
                    toast.error(friendlyError(error, t("Failed")));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {saving ? t("Saving…") : t("Save changes")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {canManage && (
        <Dialog
          open={planCable !== null}
          onOpenChange={(value) => {
            if (!value) setPlanCable(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {t("Change Internet plan")} {planCable?.code ?? ""}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "Choose the first billing month for the new plan. Issued bills keep their saved charges.",
                )}
              </DialogDescription>
            </DialogHeader>
            {planCable?.planAssignments &&
              planCable.planAssignments.length > 0 && (
                <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-xs">
                  <p className="font-medium text-foreground">
                    {t("Scheduled plan changes")}
                  </p>
                  {planCable.planAssignments.map((entry) => (
                    <div
                      key={entry.effectiveMonth}
                      className="flex items-center justify-between gap-2 text-muted-foreground"
                    >
                      <span className="font-mono">{entry.effectiveMonth}</span>
                      <span>
                        {plans?.find((plan) => plan._id === entry.planId)
                          ?.name ?? t("Unavailable")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            <form
              className="space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                const plan = plans?.find((row) => row._id === nextPlanId);
                if (!plan || !planCable || !effectiveMonth) return;
                setSaving(true);
                try {
                  await reassign({
                    id: planCable._id,
                    planId: plan._id,
                    effectiveMonth,
                  });
                  setPlanCable(null);
                  toast.success(t("Plan change scheduled"));
                } catch (error) {
                  toast.error(
                    friendlyError(error, t("Unable to change plan")),
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              <div className="space-y-1.5">
                <Label>{t("New plan")}</Label>
                <Select
                  value={nextPlanId}
                  onValueChange={setNextPlanId}
                  disabled={saving}
                >
                  <SelectTrigger className="w-full" aria-label={t("New plan")}>
                    <SelectValue placeholder={t("Select plan…")} />
                  </SelectTrigger>
                  <SelectContent>
                    {plans
                      ?.filter((plan) => !plan.retired)
                      .map((plan) => (
                        <SelectItem key={plan._id} value={plan._id}>
                          {plan.name} · {plan.allowanceGb} GB ·{" "}
                          {fmtMoney(plan.monthlyPrice, plan.currency ?? "USD")}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="internet-plan-month">
                  {t("Effective billing month")}
                </Label>
                <Input
                  id="internet-plan-month"
                  type="month"
                  required
                  value={effectiveMonth}
                  onChange={(event) => setEffectiveMonth(event.target.value)}
                />
              </div>
              <DialogFooter>
                <Button
                  type="submit"
                  disabled={saving || !nextPlanId || !effectiveMonth}
                >
                  {saving ? t("Saving…") : t("Save plan change")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {canManage && (
        <Dialog
          open={remap !== null}
          onOpenChange={(value) => {
            if (!value) {
              setRemap(null);
              setRemapClientId("");
            }
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Link2 className="size-5 text-primary" />{" "}
                {t("Move {kind} {code}", {
                  kind: t("Internet cable"),
                  code: remap?.code ?? "",
                })}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "Choose the client who will be billed for this {kind}. Its cabinet stays the same.",
                  { kind: t("Internet cable") },
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label>{t("New client")}</Label>
              <SearchCombobox
                value={remapClientId}
                onValueChange={(value) =>
                  setRemapClientId(
                    clients?.find((client) => client._id === value)?._id ?? "",
                  )
                }
                searchValue={clientSearch}
                onSearchValueChange={setClientSearch}
                options={(clients ?? [])
                  .filter((client) => remap === null || client._id !== remap.clientId)
                  .map((client) => ({
                    value: client._id,
                    label: `${client.name} ${client.family ?? ""}`.trim(),
                    hint: client.code,
                  }))}
                placeholder={t("Select client…")}
                searchPlaceholder={t("Search client name or code…")}
                emptyText={
                  clientSearch.trim().length < 2
                    ? t("Type at least 2 characters to search.")
                    : t("No clients found.")
                }
              />
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setRemap(null);
                  setRemapClientId("");
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                disabled={!remapClientId}
                onClick={async () => {
                  if (!remap || !remapClientId) return;
                  try {
                    await update({ id: remap._id, clientId: remapClientId });
                    toast.success(
                      t("{code} moved to {name}", {
                        code: remap.code,
                        name: clientNameFor(remapClientId),
                      }),
                    );
                    setRemap(null);
                    setRemapClientId("");
                  } catch (error) {
                    toast.error(friendlyError(error, t("Move failed")));
                  }
                }}
              >
                {t("Move")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <DataTable
        columns={columns}
        rows={cables}
        rowKey={(cable) => cable._id}
        pageSize={pageSize}
        pageSizeChoices={[25, 50, 100]}
        maxPageSize={100}
        totalRecordCount={
          isScoped
            ? undefined
            : exactTotalForUnfilteredQuery(
                totalRecordCount,
                totalRecordCount != null,
                Boolean(searchInput.trim() || statusFilter),
              )
        }
        isLoading={cablePage === undefined}
        cursorNavigation={{
          pageNumber: activeCursor.pageIndex + 1,
          canPrevious: activeCursor.pageIndex > 0,
          canNext: Boolean(cablePage && !cablePage.isDone),
          onPrevious: () =>
            setCursorState((state) =>
              getPreviousCursorPageState(state, queryKey),
            ),
          onNext: () => {
            if (!cablePage || cablePage.isDone) return;
            setCursorState((state) =>
              getNextCursorPageState(state, queryKey, cablePage.continueCursor),
            );
          },
          onPageSizeChange: setPageSize,
        }}
        serverSearch={search.length >= 2}
        onSearchChange={setSearchInput}
        onFilteredChange={setFilters}
        searchPlaceholder={t("Search cable code…")}
        filters={[
          {
            key: "status",
            label: t("Status"),
            options: ASSET_STATUSES.map((status) => ({
              value: status,
              label: t(status),
            })),
            match: (cable, value) => cable.status === value,
          },
        ]}
        emptyState={
          search.length >= 2 ? undefined : (
            <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
              <Globe className="size-6" />
              {t("No Internet cables yet.")}
            </span>
          )
        }
      />
      {!isScoped && (
        <p className="mt-3 text-center text-xs text-muted-foreground">
          {t(
            "Search and status filters apply across all Internet cables before pagination.",
          )}
        </p>
      )}

      <StatusTaskPrompt
        ctx={taskCtx}
        onOpenChange={(value) => {
          if (!value) setTaskCtx(null);
        }}
      />
    </div>
  );
}
