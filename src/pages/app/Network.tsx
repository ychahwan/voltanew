import { InternetServices } from "./network/internet-services";
import { useQuery, useMutation } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useState, useMemo, useEffect } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { friendlyError } from "@/lib/auth-error";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import {
  StatusTaskPrompt,
  type StatusTaskContext,
} from "@/components/StatusTaskPrompt";
import { useAuth } from "@/hooks/use-auth";
import { DirectoryMetrics } from "@/components/DirectoryMetrics";
import { useLanguage } from "@/lib/i18n";
import { ROLES } from "@/convex/schema";
import { switchTypeLabels } from "@/lib/switch-types";
import { fmtMoney, parseMoneyToCents } from "@/lib/format";
import {
  exactTotalForUnfilteredQuery,
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";
import { LIMITS } from "@/lib/limits";
import {
  BadgePercent,
  Cable,
  Globe,
  History,
  Link2,
  Eye,
  Pencil,
  Plus,
  PlugZap,
  Trash2,
  Tv,
  Zap,
} from "lucide-react";

import {
  ASSET_STATUSES,
  CABLE_STATUS_STYLE,
  EMPTY_CABLES,
  EMPTY_SWITCHES,
  SWITCH_BILLING_MODES,
  isAssetStatus,
  isBillingMode,
  isPricingMode,
  type CableForm,
  type Switch,
  type SwitchForm,
  type TvCable,
} from "./network/network-types";

export default function Network() {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const canManageNetwork =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const [cableSearchInput, setCableSearchInput] = useState("");
  const [switchSearchInput, setSwitchSearchInput] = useState("");
  const [cableSearch, setCableSearch] = useState("");
  const [switchSearch, setSwitchSearch] = useState("");
  const [cableFilters, setCableFilters] = useState<Record<string, string>>({});
  const [switchFilters, setSwitchFilters] = useState<Record<string, string>>(
    {},
  );
  const [cableSort, setCableSort] = useState<{ key: "code" | "status"; direction: "asc" | "desc" }>({ key: "code", direction: "asc" });
  const [switchSort, setSwitchSort] = useState<{ key: "code"; direction: "asc" | "desc" }>({ key: "code", direction: "asc" });
  const [cablePageSize, setCablePageSize] = useState(25);
  const [switchPageSize, setSwitchPageSize] = useState(25);
  const [cableCursorState, setCableCursorState] = useState<CursorPageState>({
    queryKey: "",
    cursors: [null],
    pageIndex: 0,
  });
  const [switchCursorState, setSwitchCursorState] = useState<CursorPageState>({
    queryKey: "",
    cursors: [null],
    pageIndex: 0,
  });
  useEffect(() => {
    const timer = window.setTimeout(
      () => setCableSearch(cableSearchInput.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [cableSearchInput]);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSwitchSearch(switchSearchInput.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [switchSearchInput]);
  const cableStatus = ASSET_STATUSES.find(
    (status) => status === cableFilters.status,
  );
  const switchStatus = ASSET_STATUSES.find(
    (status) => status === switchFilters.status,
  );
  const switchBillingMode = SWITCH_BILLING_MODES.find(
    (mode) => mode === switchFilters.billingMode,
  );
  const cableQueryKey = JSON.stringify([
    cableSearch,
    cableStatus ?? "",
    cableSort.key,
    cableSort.direction,
    cablePageSize,
  ]);
  const switchQueryKey = JSON.stringify([
    switchSearch,
    switchFilters.type ?? "",
    switchBillingMode ?? "",
    switchStatus ?? "",
    switchSort.key,
    switchSort.direction,
    switchPageSize,
  ]);
  const activeCableCursor = getCursorPageState(cableCursorState, cableQueryKey);
  const activeSwitchCursor = getCursorPageState(
    switchCursorState,
    switchQueryKey,
  );
  const cablePage = useQuery(api.network.tvCablePage, {
    ...(cableSearch.length >= 2 ? { search: cableSearch } : {}),
    ...(cableStatus ? { status: cableStatus } : {}),
    sortBy: cableSort.key,
    sortDirection: cableSort.direction,
    paginationOpts: {
      cursor: activeCableCursor.cursors[activeCableCursor.pageIndex] ?? null,
      numItems: cablePageSize,
    },
  });
  const switchPage = useQuery(api.network.switchPage, {
    ...(switchSearch.length >= 2 ? { search: switchSearch } : {}),
    ...(switchFilters.type ? { type: switchFilters.type } : {}),
    ...(switchBillingMode ? { billingMode: switchBillingMode } : {}),
    ...(switchStatus ? { status: switchStatus } : {}),
    sortBy: switchSort.key,
    sortDirection: switchSort.direction,
    paginationOpts: {
      cursor: activeSwitchCursor.cursors[activeSwitchCursor.pageIndex] ?? null,
      numItems: switchPageSize,
    },
  });
  const directoryCounts = useQuery(api.network.directoryCounts, {});
  const internetCounts = useQuery(api.internet.counts, {});
  const cableCount = directoryCounts?.tvCables;
  const switchCount = directoryCounts?.switches;
  const cables = cablePage?.page ?? EMPTY_CABLES;
  const switches = switchPage?.page ?? EMPTY_SWITCHES;
  const settings = useQuery(api.settings.get, {});

  const createCable = useMutation(api.network.createTvCable);
  const updateCable = useMutation(api.network.updateTvCable);
  const removeCable = useMutation(api.network.removeTvCable);
  const createSwitch = useMutation(api.network.createSwitch);
  const updateSwitch = useMutation(api.network.updateSwitch);
  const removeSwitch = useMutation(api.network.removeSwitch);

  const [cableOpen, setCableOpen] = useState(false);
  const [remap, setRemap] = useState<
    | {
        kind: "cable";
        id: Id<"tvCables">;
        code: string;
        clientId: Id<"clients">;
      }
    | {
        kind: "switch";
        id: Id<"switches">;
        code: string;
        clientId: Id<"clients">;
      }
    | null
  >(null);
  const [remapClientId, setRemapClientId] = useState<Id<"clients"> | "">("");
  const [clientSearch, setClientSearch] = useState("");
  const [cabinetSearch, setCabinetSearch] = useState("");
  // Offered after a status change on a cable/switch (task template prompt).
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);

  const setCableWaived = async (row: TvCable, waived: boolean) => {
    try {
      await updateCable({ id: row._id, waived });
      toast.success(
        waived
          ? t("{code} waived — excluded from billing", { code: row.code })
          : t("{code} back on normal billing", { code: row.code }),
      );
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };
  const setSwitchWaived = async (row: Switch, waived: boolean) => {
    try {
      await updateSwitch({ id: row._id, waived });
      toast.success(
        waived
          ? t("{code} waived — excluded from billing", { code: row.code })
          : t("{code} back on normal billing", { code: row.code }),
      );
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };
  const [editCable, setEditCable] = useState<TvCable | null>(null);
  const [internetOpen, setInternetOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [editSwitch, setEditSwitch] = useState<Switch | null>(null);
  const [cableForm, setCableForm] = useState<CableForm>({
    clientId: "",
    cabinetId: "",
    code: "",
    price: "",
    priceMode: "official" as "official" | "fixed" | "percent",
    percentOf: "",
    status: "active",
  });
  const [switchForm, setSwitchForm] = useState<SwitchForm>({
    clientId: "",
    cabinetId: "",
    code: "",
    cableCode: "",
    type: "",
    billingMode: "fixed" as "fixed" | "consumption",
    price: "",
    priceMode: "official" as "official" | "fixed" | "percent",
    percentOf: "",
    status: "active",
  });
  const selectedClientIds = [
    cableForm.clientId,
    switchForm.clientId,
    remapClientId,
  ].filter((id): id is Id<"clients"> => id !== "");
  const clients = useQuery(
    api.network.searchClientOptions,
    canManageNetwork
      ? { q: clientSearch, selectedIds: selectedClientIds }
      : "skip",
  );
  const tvCabinets = useQuery(
    api.network.searchCabinetOptions,
    canManageNetwork
      ? {
          q: cabinetSearch,
          kind: "tv",
          selectedIds: cableForm.cabinetId ? [cableForm.cabinetId] : [],
        }
      : "skip",
  );
  const electricityCabinets = useQuery(
    api.network.searchCabinetOptions,
    canManageNetwork
      ? {
          q: cabinetSearch,
          kind: "electricity",
          selectedIds: switchForm.cabinetId ? [switchForm.cabinetId] : [],
        }
      : "skip",
  );
  const selectClient = (value: string): Id<"clients"> | "" =>
    clients?.find((client) => client._id === value)?._id ?? "";
  const selectCabinet = (
    value: string,
    options: typeof tvCabinets,
  ): Id<"cabinets"> | "" =>
    options?.find((cabinet) => cabinet._id === value)?._id ?? "";

  // Type options from the tenant's catalog (Settings → Electricity), plus
  // any label still present on existing switches so old rows stay editable.
  const switchTypeOptions = useMemo(() => {
    const fromCatalog = switchTypeLabels(settings?.switchTypes ?? []);
    const seen = new Set(fromCatalog);
    for (const s of switches ?? []) {
      if (!seen.has(s.type)) {
        seen.add(s.type);
        fromCatalog.push(s.type);
      }
    }
    if (switchFilters.type && !seen.has(switchFilters.type)) {
      fromCatalog.push(switchFilters.type);
    }
    return fromCatalog;
  }, [settings?.switchTypes, switches, switchFilters.type]);

  const blankSwitchForm = () =>
    setSwitchForm({
      clientId: "",
      cabinetId: "",
      code: "",
      cableCode: "",
      type: switchTypeOptions[0] ?? "",
      billingMode: "fixed",
      price: "",
      priceMode: "official",
      percentOf: "",
      status: "active",
    });

  const openCableEdit = (c: TvCable) => {
    setEditCable(c);
    setCableForm({
      activationDate: c.activationDate ?? "",
      clientId: c.clientId,
      cabinetId: c.cabinetId,
      code: c.code,
      price: c.price !== undefined ? (c.price / 100).toFixed(2) : "",
      priceMode: (c.priceMode ?? "official") as
        | "official"
        | "fixed"
        | "percent",
      percentOf: c.percentOf !== undefined ? String(c.percentOf) : "",
      status: c.status,
    });
    setCableOpen(true);
  };

  const openSwitchEdit = (s: Switch) => {
    setEditSwitch(s);
    setSwitchForm({
      activationDate: s.activationDate ?? "",
      clientId: s.clientId,
      cabinetId: s.cabinetId,
      code: s.code,
      cableCode: s.cableCode,
      type: s.type,
      billingMode: s.billingMode,
      price: s.price !== undefined ? (s.price / 100).toFixed(2) : "",
      priceMode: (s.priceMode ?? "official") as
        | "official"
        | "fixed"
        | "percent",
      percentOf: s.percentOf !== undefined ? String(s.percentOf) : "",
      status: s.status,
    });
    setSwitchOpen(true);
  };

  const clientName = (id: string) => {
    const c = clients?.find((cl) => cl._id === id);
    return c ? `${c.name} ${c.family ?? ""}`.trim() : id;
  };

  const cableColumns: Column<TvCable>[] = [
    {
      key: "code",
      header: t("Code"),
      sortable: cableSearch.length < 2,
      value: (c) => c.code,
      render: (c) => (
        <Link
          to={`/app/network/cables/${c._id}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
          title={t("View cable details")}
        >
          <Cable className="size-3.5" /> {c.code}
        </Link>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      sortable: false,
      value: (c) => c.clientName,
      render: (c) => (
        <Link
          to={`/app/clients/${c.clientId}`}
          className="text-primary hover:underline"
        >
          {c.clientName}
        </Link>
      ),
    },
    {
      key: "cabinet",
      header: t("Cabinet"),
      sortable: false,
      value: (c) => c.cabinetCode,
      render: (c) => (
        <Link
          to={`/app/cabinets/${c.cabinetId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          title={t("Open cabinet details")}
        >
          <Tv className="size-3.5" /> {c.cabinetCode}
        </Link>
      ),
    },
    {
      key: "price",
      header: t("Price"),
      sortable: false,
      value: (c) => c.price ?? -1,
      render: (c) => {
        if (c.priceMode === "percent") {
          return (
            <span className="inline-flex items-center gap-1">
              <Badge
                variant="outline"
                className="border-0 bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
              >
                {t("{percent}% of official", {
                  percent: String(c.percentOf ?? 100),
                })}
              </Badge>
            </span>
          );
        }
        return c.price !== undefined ? (
          fmtMoney(c.price, "USD")
        ) : (
          <span className="text-muted-foreground">{t("official")}</span>
        );
      },
    },
    {
      key: "status",
      header: t("Status"),
      sortable: cableSearch.length < 2,
      value: (c) => c.status,
      render: (c) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge className={`border-0 ${CABLE_STATUS_STYLE[c.status]}`}>
            {t(c.status)}
          </Badge>
          {c.waived && (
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
      render: (c) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-primary hover:text-primary/80"
            onClick={() => openCableEdit(c)}
            title={t("Edit cable")}
            aria-label={t("Edit cable")}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            asChild
            title={t("History")}
            aria-label={t("View cable history")}
          >
            <Link to={`/app/network/cables/${c._id}?tab=history`}>
              <History className="size-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() =>
              setRemap({
                kind: "cable",
                id: c._id,
                code: c.code,
                clientId: c.clientId,
              })
            }
            title={t("Move to another client")}
            aria-label={t("Move cable to another client")}
          >
            <Link2 className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={
              c.waived
                ? "size-8 text-violet-600 dark:text-violet-300"
                : "size-8 text-muted-foreground hover:text-foreground"
            }
            onClick={() => setCableWaived(c, !c.waived)}
            disabled={c.clientStatus === "archived"}
            title={
              c.waived
                ? t("Remove waiver (resume billing)")
                : t("Waive from billing")
            }
            aria-label={
              c.waived
                ? t("Remove waiver from cable")
                : t("Waive cable from billing")
            }
          >
            <BadgePercent className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            onClick={async () => {
              try {
                await removeCable({ id: c._id });
                toast.success(t("Cable removed"));
              } catch (e) {
                toast.error(friendlyError(e, t("Failed")));
              }
            }}
            title={t("Delete cable")}
            aria-label={t("Delete cable")}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  const switchColumns: Column<Switch>[] = [
    {
      key: "code",
      header: t("Switch"),
      value: (s) => s.code,
      render: (s) => (
        <Link
          to={`/app/network/switches/${s._id}`}
          className="inline-flex items-start gap-1.5 text-start font-mono text-xs text-primary hover:underline"
          title={t("View switch details")}
        >
          <Zap className="mt-0.5 size-3.5" />
          <span>
            {s.code}
            <span className="block font-sans text-xs text-muted-foreground">
              {t("cable")} {s.cableCode}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: "type",
      header: t("Type"),
      sortable: false,
      value: (s) => s.type,
      render: (s) => (
        <Badge
          variant="secondary"
          className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
        >
          {s.type}
        </Badge>
      ),
    },
    {
      key: "billingMode",
      header: t("Billing"),
      sortable: false,
      value: (s) => s.billingMode,
      render: (s) =>
        s.billingMode === "fixed" ? t("Fixed") : t("Consumption"),
    },
    {
      key: "client",
      header: t("Client"),
      sortable: false,
      value: (s) => s.clientName,
      render: (s) => (
        <Link
          to={`/app/clients/${s.clientId}`}
          className="text-primary hover:underline"
        >
          {s.clientName}
        </Link>
      ),
    },
    {
      key: "cabinet",
      header: t("Cabinet"),
      sortable: false,
      value: (s) => s.cabinetCode,
      render: (s) => (
        <Link
          to={`/app/cabinets/${s.cabinetId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          title={t("Open cabinet details")}
        >
          <Zap className="size-3.5" /> {s.cabinetCode}
        </Link>
      ),
    },
    {
      key: "status",
      header: t("Status"),
      sortable: false,
      value: (s) => s.status,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge className={`border-0 ${CABLE_STATUS_STYLE[s.status]}`}>
            {t(s.status)}
          </Badge>
          {s.waived && (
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
      render: (s) => (
        <div className="flex items-center gap-1">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
          >
            <Link
              to={`/app/network/switches/${s._id}`}
              title={t("View switch details")}
              aria-label={t("View switch details")}
            >
              <Eye className="size-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-primary hover:text-primary/80"
            onClick={() => openSwitchEdit(s)}
            title={t("Edit switch")}
            aria-label={t("Edit switch")}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            asChild
            title={t("History")}
            aria-label={t("View switch history")}
          >
            <Link to={`/app/network/switches/${s._id}?tab=history`}>
              <History className="size-4" />
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() =>
              setRemap({
                kind: "switch",
                id: s._id,
                code: s.code,
                clientId: s.clientId,
              })
            }
            title={t("Move to another client")}
            aria-label={t("Move switch to another client")}
          >
            <Link2 className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={
              s.waived
                ? "size-8 text-violet-600 dark:text-violet-300"
                : "size-8 text-muted-foreground hover:text-foreground"
            }
            onClick={() => setSwitchWaived(s, !s.waived)}
            disabled={s.clientStatus === "archived"}
            title={
              s.waived
                ? t("Remove waiver (resume billing)")
                : t("Waive from billing")
            }
            aria-label={
              s.waived
                ? t("Remove waiver from switch")
                : t("Waive switch from billing")
            }
          >
            <BadgePercent className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            onClick={async () => {
              try {
                await removeSwitch({ id: s._id });
                toast.success(t("Switch removed"));
              } catch (e) {
                toast.error(friendlyError(e, t("Failed")));
              }
            }}
            title={t("Delete switch (archives if it has readings)")}
            aria-label={t("Delete switch")}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <Cable className="size-6 text-primary" /> {t("Services")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t(
              "Manage client electricity switches, TV cables and Internet connections.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageNetwork && (
            <Button variant="outline" onClick={() => setInternetOpen(true)}>
              <Plus className="size-4" /> {t("New Internet cable")}
            </Button>
          )}
          <Button onClick={() => setCableOpen(true)}>
            <Plus className="size-4" /> {t("New TV cable")}
          </Button>
          <Button variant="outline" onClick={() => setSwitchOpen(true)}>
            <Plus className="size-4" /> {t("New switch")}
          </Button>
        </div>
      </div>

      <DirectoryMetrics
        locale={lang}
        metrics={[
          {
            label: t("Connected devices"),
            count:
              cableCount == null || switchCount == null || internetCounts?.total == null
                ? null
                : cableCount + switchCount + (internetCounts?.total ?? 0),
            icon: PlugZap,
          },
          {
            label: t("Internet cables"),
            count: internetCounts?.total ?? null,
            icon: Globe,
          },
          { label: t("TV cables"), count: cableCount, icon: Cable },
          { label: t("Switches"), count: switchCount, icon: Zap },
        ]}
      />

      <Tabs defaultValue="switches">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-4" /> {t("Switches")}
            </TabsTrigger>
            <TabsTrigger value="cables" className="gap-1.5">
              <Cable className="size-4" /> {t("TV cables")}
            </TabsTrigger>
            <TabsTrigger value="internet" className="gap-1.5">
              <Globe className="size-4" /> {t("Internet cables")}
            </TabsTrigger>
          </TabsList>

          {/* New / edit cable dialog (trigger lives in the page header) */}
          <Dialog
            open={cableOpen}
            onOpenChange={(o) => {
              setCableOpen(o);
              if (!o) setEditCable(null);
            }}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {editCable ? t("Edit TV cable") : t("New TV cable")}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label>{t("Client")}</Label>
                  <SearchCombobox
                    value={cableForm.clientId}
                    onValueChange={(value) =>
                      setCableForm({
                        ...cableForm,
                        clientId: selectClient(value),
                      })
                    }
                    searchValue={clientSearch}
                    onSearchValueChange={setClientSearch}
                    disabled={!!editCable}
                    options={(clients ?? []).map((c) => ({
                      value: c._id,
                      label: `${c.name} ${c.family ?? ""} (${c.code})`,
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
                <div className="space-y-1.5">
                  <Label>{t("TV cabinet")}</Label>
                  <SearchCombobox
                    value={cableForm.cabinetId}
                    onValueChange={(value) =>
                      setCableForm({
                        ...cableForm,
                        cabinetId: selectCabinet(value, tvCabinets),
                      })
                    }
                    searchValue={cabinetSearch}
                    onSearchValueChange={setCabinetSearch}
                    disabled={!!editCable}
                    options={(tvCabinets ?? []).map((c) => ({
                      value: c._id,
                      label: `${c.name} (${c.code})`,
                    }))}
                    placeholder={t("Select cabinet…")}
                    searchPlaceholder={t("Search cabinet code…")}
                    emptyText={
                      cabinetSearch.trim().length < 2
                        ? t("Type at least 2 characters to search.")
                        : t("No cabinets found.")
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Cable code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={cableForm.code}
                      disabled={!!editCable}
                      onChange={(e) =>
                        setCableForm({ ...cableForm, code: e.target.value })
                      }
                      placeholder="TVC-010"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>
                    {t("Price (USD; blank = default {default})", {
                        default: settings
                          ? fmtMoney(settings.defaultCablePrice, "USD")
                          : "…",
                      })}
                    </Label>
                    <Input
                      maxLength={LIMITS.numeric}
                      value={cableForm.price}
                      onChange={(e) =>
                        setCableForm({ ...cableForm, price: e.target.value })
                      }
                      placeholder="5.00"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>{t("Activation date")}</Label>
                    <Input
                      aria-label={t("Activation date")}
                      type="date"
                      value={cableForm.activationDate ?? ""}
                      onChange={(event) =>
                        setCableForm({
                          ...cableForm,
                          activationDate: event.target.value,
                        })
                      }
                    />
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "Fixed monthly fees include the activation day. Leave blank for a full month.",
                      )}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Pricing")}</Label>
                    <Select
                      value={cableForm.priceMode}
                      onValueChange={(value) => {
                        if (isPricingMode(value))
                          setCableForm((current) => ({
                            ...current,
                            priceMode: value,
                          }));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="official">
                          {t("Official price")}
                        </SelectItem>
                        <SelectItem value="fixed">
                          {t("Fixed override")}
                        </SelectItem>
                        <SelectItem value="percent">
                          {t("% of official")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {cableForm.priceMode === "percent" && (
                    <div className="space-y-1.5">
                      <Label>{t("Percent of official")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={cableForm.percentOf}
                        onChange={(e) =>
                          setCableForm({
                            ...cableForm,
                            percentOf: e.target.value,
                          })
                        }
                        placeholder="e.g. 50"
                        inputMode="numeric"
                      />
                    </div>
                  )}
                </div>
                {editCable && (
                  <div className="space-y-1.5">
                    <Label>{t("Status")}</Label>
                    <Select
                      value={cableForm.status}
                      onValueChange={(value) => {
                        if (isAssetStatus(value))
                          setCableForm((current) => ({
                            ...current,
                            status: value,
                          }));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="suspended">Suspended</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button
                  disabled={
                    !cableForm.clientId ||
                    !cableForm.cabinetId ||
                    !cableForm.code
                  }
                  onClick={async () => {
                    try {
                      const price = cableForm.price
                        ? parseMoneyToCents(cableForm.price)
                        : undefined;
                      const percentOf = cableForm.percentOf
                        ? Number(cableForm.percentOf)
                        : undefined;
                      if (
                        cableForm.priceMode === "percent" &&
                        (!percentOf || !Number.isInteger(percentOf))
                      ) {
                        throw new Error(t("Percent must be a whole number"));
                      }
                      if (editCable) {
                        await updateCable({
                          id: editCable._id,
                          price,
                          activationDate: cableForm.activationDate,
                          priceMode: cableForm.priceMode,
                          percentOf,
                          status: cableForm.status,
                        });
                        toast.success(t("Cable updated"));
                        if (
                          cableForm.status !== editCable.status &&
                          user?.tenantId
                        ) {
                          setTaskCtx({
                            entityLabel: `${t("TV cable")} ${cableForm.code}`,
                            status: cableForm.status,
                            zone: editCable.cabinetZone,
                            tenantId: user.tenantId,
                          });
                        }
                      } else {
                        const clientId = cableForm.clientId;
                        const cabinetId = cableForm.cabinetId;
                        if (!clientId || !cabinetId)
                          throw new Error(
                            t("Select a client and cabinet first."),
                          );
                        await createCable({
                          clientId,
                          cabinetId,
                          code: cableForm.code,
                          price,
                          activationDate: cableForm.activationDate,
                          priceMode: cableForm.priceMode,
                          percentOf,
                        });
                        toast.success(t("TV cable created"));
                      }
                      setCableOpen(false);
                      setEditCable(null);
                      setCableForm({
                        clientId: "",
                        cabinetId: "",
                        code: "",
                        price: "",
                        priceMode: "official",
                        percentOf: "",
                        status: "active",
                      });
                    } catch (e) {
                      toast.error(friendlyError(e, "Failed"));
                    }
                  }}
                >
                  {editCable ? t("Save changes") : t("Create cable")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* New / edit switch dialog (trigger lives in the page header) */}
          <Dialog
            open={switchOpen}
            onOpenChange={(o) => {
              setSwitchOpen(o);
              if (!o) setEditSwitch(null);
            }}
          >
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>
                  {editSwitch ? t("Edit switch") : t("New electricity switch")}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Client")}</Label>
                    <SearchCombobox
                      value={switchForm.clientId}
                      onValueChange={(value) =>
                        setSwitchForm({
                          ...switchForm,
                          clientId: selectClient(value),
                        })
                      }
                      searchValue={clientSearch}
                      onSearchValueChange={setClientSearch}
                      disabled={!!editSwitch}
                      options={(clients ?? []).map((c) => ({
                        value: c._id,
                        label: `${c.name} ${c.family ?? ""} (${c.code})`,
                        hint: c.phone,
                      }))}
                      placeholder={t("Select client…")}
                      searchPlaceholder={t("Search name, code, or phone…")}
                      emptyText={
                        clientSearch.trim().length < 2
                          ? t("Type at least 2 characters to search.")
                          : t("No clients found.")
                      }
                    />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Electricity cabinet")}</Label>
                    <SearchCombobox
                      value={switchForm.cabinetId}
                      onValueChange={(value) =>
                        setSwitchForm({
                          ...switchForm,
                          cabinetId: selectCabinet(value, electricityCabinets),
                        })
                      }
                      searchValue={cabinetSearch}
                      onSearchValueChange={setCabinetSearch}
                      disabled={!!editSwitch}
                      options={(electricityCabinets ?? []).map((c) => ({
                        value: c._id,
                        label: `${c.name} (${c.code})`,
                        hint: c.zone,
                      }))}
                      placeholder={t("Select cabinet…")}
                      searchPlaceholder={t("Search name or code…")}
                      emptyText={
                        cabinetSearch.trim().length < 2
                          ? t("Type at least 2 characters to search.")
                          : t("No cabinets found.")
                      }
                    />
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Switch code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={switchForm.code}
                      disabled={!!editSwitch}
                      onChange={(e) =>
                        setSwitchForm({ ...switchForm, code: e.target.value })
                      }
                      placeholder="SW-010"
                    />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Cable code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={switchForm.cableCode}
                      onChange={(e) =>
                        setSwitchForm({
                          ...switchForm,
                          cableCode: e.target.value,
                        })
                      }
                      placeholder="ELC-A1"
                    />
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Type")}</Label>
                    <Select
                      value={switchForm.type || undefined}
                      onValueChange={(v) =>
                        setSwitchForm({ ...switchForm, type: v })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("Select type…")} />
                      </SelectTrigger>
                      <SelectContent>
                        {switchTypeOptions.map((ty) => (
                          <SelectItem key={ty} value={ty}>
                            {ty}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Billing")}</Label>
                    <Select
                      value={switchForm.billingMode}
                      onValueChange={(value) => {
                        if (isBillingMode(value))
                          setSwitchForm((current) => ({
                            ...current,
                            billingMode: value,
                          }));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fixed">{t("Fixed sum")}</SelectItem>
                        <SelectItem value="consumption">
                          {t("By consumption")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {switchForm.billingMode === "fixed" && (
                  <div className="min-w-0 space-y-1.5">
                    <Label className="block whitespace-normal leading-5">
                      {t("Fixed price (blank = type default)")}
                    </Label>
                    <Input
                      maxLength={LIMITS.numeric}
                      value={switchForm.price}
                      onChange={(e) =>
                        setSwitchForm({ ...switchForm, price: e.target.value })
                      }
                      placeholder="3.00"
                    />
                  </div>
                )}
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t("Activation date")}</Label>
                    <Input
                      aria-label={t("Activation date")}
                      type="date"
                      value={switchForm.activationDate ?? ""}
                      onChange={(event) =>
                        setSwitchForm({
                          ...switchForm,
                          activationDate: event.target.value,
                        })
                      }
                    />
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "Fixed monthly fees include the activation day. Leave blank for a full month.",
                      )}
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <Label>{t("Pricing")}</Label>
                    <Select
                      value={switchForm.priceMode}
                      onValueChange={(value) => {
                        if (isPricingMode(value))
                          setSwitchForm((current) => ({
                            ...current,
                            priceMode: value,
                          }));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="official">
                          {t("Official price")}
                        </SelectItem>
                        <SelectItem value="fixed">
                          {t("Fixed override")}
                        </SelectItem>
                        <SelectItem value="percent">
                          {t("% of official")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {switchForm.priceMode === "percent" && (
                    <div className="min-w-0 space-y-1.5">
                      <Label>{t("Percent of official")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={switchForm.percentOf}
                        onChange={(e) =>
                          setSwitchForm({
                            ...switchForm,
                            percentOf: e.target.value,
                          })
                        }
                        placeholder="e.g. 50"
                        inputMode="numeric"
                      />
                    </div>
                  )}
                </div>
                {editSwitch && (
                  <div className="space-y-1.5">
                    <Label>{t("Status")}</Label>
                    <Select
                      value={switchForm.status}
                      onValueChange={(value) => {
                        if (isAssetStatus(value))
                          setSwitchForm((current) => ({
                            ...current,
                            status: value,
                          }));
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="suspended">Suspended</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button
                  disabled={
                    !switchForm.clientId ||
                    !switchForm.cabinetId ||
                    !switchForm.code ||
                    !switchForm.cableCode ||
                    !switchForm.type
                  }
                  onClick={async () => {
                    try {
                      const price = switchForm.price
                        ? parseMoneyToCents(switchForm.price)
                        : undefined;
                      const percentOf = switchForm.percentOf
                        ? Number(switchForm.percentOf)
                        : undefined;
                      if (
                        switchForm.priceMode === "percent" &&
                        (!percentOf || !Number.isInteger(percentOf))
                      ) {
                        throw new Error("Percent must be a whole number");
                      }
                      if (editSwitch) {
                        await updateSwitch({
                          id: editSwitch._id,
                          cableCode: switchForm.cableCode,
                          type: switchForm.type,
                          billingMode: switchForm.billingMode,
                          price,
                          activationDate: switchForm.activationDate,
                          priceMode: switchForm.priceMode,
                          percentOf,
                          status: switchForm.status,
                        });
                        toast.success(t("Switch updated"));
                        if (
                          switchForm.status !== editSwitch.status &&
                          user?.tenantId
                        ) {
                          setTaskCtx({
                            entityLabel: `${t("Switch")} ${switchForm.code}`,
                            status: switchForm.status,
                            zone: editSwitch.cabinetZone,
                            tenantId: user.tenantId,
                          });
                        }
                      } else {
                        const clientId = switchForm.clientId;
                        const cabinetId = switchForm.cabinetId;
                        if (!clientId || !cabinetId)
                          throw new Error(
                            t("Select a client and cabinet first."),
                          );
                        await createSwitch({
                          clientId,
                          cabinetId,
                          code: switchForm.code,
                          cableCode: switchForm.cableCode,
                          type: switchForm.type,
                          billingMode: switchForm.billingMode,
                          price,
                          activationDate: switchForm.activationDate,
                          priceMode: switchForm.priceMode,
                          percentOf,
                        });
                        toast.success(t("Switch created"));
                      }
                      setSwitchOpen(false);
                      setEditSwitch(null);
                      blankSwitchForm();
                    } catch (e) {
                      toast.error(friendlyError(e, "Failed"));
                    }
                  }}
                >
                  {editSwitch ? t("Save changes") : t("Create switch")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <TabsContent
          forceMount
          value="internet"
          className="mt-4 data-[state=inactive]:hidden"
        >
          <InternetServices
            canManage={canManageNetwork}
            open={internetOpen}
            onOpenChange={setInternetOpen}
            totalRecordCount={internetCounts?.total ?? undefined}
          />
        </TabsContent>
        <TabsContent value="cables" className="mt-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <DataTable
              columns={cableColumns}
              rows={cables}
              rowKey={(c) => c._id}
              pageSize={cablePageSize}
              pageSizeChoices={[25, 50, 100]}
              maxPageSize={100}
              totalRecordCount={exactTotalForUnfilteredQuery(
                directoryCounts?.tvCables ?? undefined,
                directoryCounts?.tvCables != null,
                Boolean(cableSearchInput.trim() || cableStatus),
              )}
              isLoading={cablePage === undefined}
              cursorNavigation={{
                pageNumber: activeCableCursor.pageIndex + 1,
                canPrevious: activeCableCursor.pageIndex > 0,
                canNext: Boolean(cablePage && !cablePage.isDone),
                onPrevious: () =>
                  setCableCursorState((state) =>
                    getPreviousCursorPageState(state, cableQueryKey),
                  ),
                onNext: () => {
                  if (!cablePage || cablePage.isDone) return;
                  setCableCursorState((state) =>
                    getNextCursorPageState(
                      state,
                      cableQueryKey,
                      cablePage.continueCursor,
                    ),
                  );
                },
                onPageSizeChange: setCablePageSize,
              }}
              serverSearch={cableSearch.length >= 2}
              serverFilters
              serverSort
              onServerSortChange={(key, direction) => {
                if (key === "code" || key === "status") {
                  setCableSort({ key, direction });
                }
              }}
              onSearchChange={setCableSearchInput}
              onFilteredChange={setCableFilters}
              searchPlaceholder={t("Search cable code…")}
              filters={[
                {
                  key: "status",
                  label: t("Status"),
                  options: ASSET_STATUSES.map((s) => ({
                    value: s,
                    label: t(s),
                  })),
                  match: (c, v) => c.status === v,
                },
              ]}
              emptyState={
                cableSearch.length >= 2 ? undefined : (
                  <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Cable className="size-6" />
                    {t("No TV cables yet.")}
                  </span>
                )
              }
            />
            <p className="mt-3 text-center text-xs text-muted-foreground">
              {t(
                "Search and status filters apply across all TV cables before pagination.",
              )}
            </p>
          </div>
        </TabsContent>

        <TabsContent value="switches" className="mt-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <DataTable
              columns={switchColumns}
              rows={switches}
              rowKey={(s) => s._id}
              pageSize={switchPageSize}
              pageSizeChoices={[25, 50, 100]}
              maxPageSize={100}
              totalRecordCount={exactTotalForUnfilteredQuery(
                directoryCounts?.switches ?? undefined,
                directoryCounts?.switches != null,
                Boolean(
                  switchSearchInput.trim() ||
                  switchFilters.type ||
                  switchBillingMode ||
                  switchStatus,
                ),
              )}
              isLoading={switchPage === undefined}
              cursorNavigation={{
                pageNumber: activeSwitchCursor.pageIndex + 1,
                canPrevious: activeSwitchCursor.pageIndex > 0,
                canNext: Boolean(switchPage && !switchPage.isDone),
                onPrevious: () =>
                  setSwitchCursorState((state) =>
                    getPreviousCursorPageState(state, switchQueryKey),
                  ),
                onNext: () => {
                  if (!switchPage || switchPage.isDone) return;
                  setSwitchCursorState((state) =>
                    getNextCursorPageState(
                      state,
                      switchQueryKey,
                      switchPage.continueCursor,
                    ),
                  );
                },
                onPageSizeChange: setSwitchPageSize,
              }}
              serverSearch={switchSearch.length >= 2}
              serverFilters
              serverSort
              onServerSortChange={(key, direction) => {
                if (key === "code") {
                  setSwitchSort({ key, direction });
                }
              }}
              onSearchChange={setSwitchSearchInput}
              onFilteredChange={setSwitchFilters}
              searchPlaceholder={t("Search switch code…")}
              filters={[
                {
                  key: "type",
                  label: t("Type"),
                  options: switchTypeOptions.map((ty) => ({
                    value: ty,
                    label: ty,
                  })),
                  match: (s, v) => s.type === v,
                },
                {
                  key: "billingMode",
                  label: t("Billing"),
                  options: [
                    { value: "fixed", label: t("Fixed") },
                    { value: "consumption", label: t("Consumption") },
                  ],
                  match: (s, v) => s.billingMode === v,
                },
                {
                  key: "status",
                  label: t("Status"),
                  options: ASSET_STATUSES.map((s2) => ({
                    value: s2,
                    label: t(s2),
                  })),
                  match: (s, v) => s.status === v,
                },
              ]}
              emptyState={
                switchSearch.length >= 2 ? undefined : (
                  <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Zap className="size-6" />
                    {t("No switches yet.")}
                  </span>
                )
              }
            />
            <p className="mt-3 text-center text-xs text-muted-foreground">
              {t(
                "Search, type, billing, and status filters apply across all switches before pagination.",
              )}
            </p>
          </div>
        </TabsContent>
      </Tabs>

      {/* Move cable/switch to another client */}
      <Dialog
        open={remap !== null}
        onOpenChange={(o) => {
          if (!o) {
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
                kind: remap?.kind ?? "",
                code: remap?.code ?? "",
              })}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Choose the client who will be billed for this {kind}. Its cabinet stays the same.",
                { kind: remap?.kind ?? "" },
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("New client")}</Label>
            <SearchCombobox
              value={remapClientId}
              onValueChange={(value) => setRemapClientId(selectClient(value))}
              searchValue={clientSearch}
              onSearchValueChange={setClientSearch}
              options={(clients ?? [])
                .filter((c) => remap === null || c._id !== remap.clientId)
                .map((c) => ({
                  value: c._id,
                  label: `${c.name} ${c.family ?? ""}`.trim(),
                  hint: c.code,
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
                if (!remap) return;
                try {
                  const clientId = remapClientId;
                  if (!clientId) throw new Error(t("Select a client first."));
                  if (remap.kind === "cable") {
                    await updateCable({ id: remap.id, clientId });
                  } else {
                    await updateSwitch({ id: remap.id, clientId });
                  }
                  toast.success(
                    t("{code} moved to {name}", {
                      code: remap.code,
                      name: clientName(clientId),
                    }),
                  );
                  setRemap(null);
                  setRemapClientId("");
                } catch (e) {
                  toast.error(friendlyError(e, t("Move failed")));
                }
              }}
            >
              {t("Move")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* After a status change, offer to create the follow-up task */}
      <StatusTaskPrompt
        ctx={taskCtx}
        onOpenChange={(o) => {
          if (!o) setTaskCtx(null);
        }}
      />
    </div>
  );
}
