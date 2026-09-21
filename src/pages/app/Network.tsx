import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { SwitchDetailsDialog } from "@/components/SwitchDetailsDialog";
import { CableDetailsDialog } from "@/components/CableDetailsDialog";
import { StatusTaskPrompt, type StatusTaskContext } from "@/components/StatusTaskPrompt";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { switchTypeLabels } from "@/lib/switch-types";
import { fmtMoney, parseMoneyToCents } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import {
  BadgePercent,
  Cable,
  History,
  Link2,
  Pencil,
  Plus,
  Trash2,
  Tv,
  Zap,
} from "lucide-react";

type Client = { _id: any; name: string; family?: string; code: string };
type Cabinet = {
  _id: string;
  kind: "tv" | "electricity";
  name: string;
  code: string;
  zone?: string;
};
type TvCable = {
  _id: any;
  code: string;
  clientId: string;
  cabinetId: string;
  price?: number;
  priceMode?: "official" | "fixed" | "percent";
  percentOf?: number;
  waived?: boolean;
  status: string;
};
type Switch = {
  _id: any;
  code: string;
  cableCode: string;
  clientId: string;
  cabinetId: string;
  type: string;
  billingMode: "fixed" | "consumption";
  price?: number;
  priceMode?: "official" | "fixed" | "percent";
  percentOf?: number;
  waived?: boolean;
  status: string;
};

// Switch-type options come from the tenant's dynamic catalog
// (settings.switchTypes, edited in Settings → Electricity) plus any legacy
// label still present on existing switches.

const CABLE_STATUS_STYLE: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  suspended: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  archived: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export default function Network() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const clients = useQuery(api.clients.list, {}) as Client[] | undefined;
  const cabinets = useQuery(api.cabinets.list, {}) as Cabinet[] | undefined;
  const cables = useQuery(api.network.listTvCables, {}) as TvCable[] | undefined;
  const switches = useQuery(api.network.listSwitches, {}) as Switch[] | undefined;
  const settings = useQuery(api.settings.get, {}) as
    | {
        currency: "USD" | "LBP";
        defaultCablePrice: number;
        switchTypes?: Array<{ capacity: number; kind: "mono" | "triphase"; fixedCost?: number }>;
      }
    | undefined;

  const createCable = useMutation(api.network.createTvCable);
  const updateCable = useMutation(api.network.updateTvCable);
  const removeCable = useMutation(api.network.removeTvCable);
  const createSwitch = useMutation(api.network.createSwitch);
  const updateSwitch = useMutation(api.network.updateSwitch);
  const removeSwitch = useMutation(api.network.removeSwitch);

  const [cableOpen, setCableOpen] = useState(false);
  const [remap, setRemap] = useState<{
    kind: "cable" | "switch";
    id: string;
    code: string;
    clientId: string;
  } | null>(null);
  const [remapClientId, setRemapClientId] = useState("");
  const [history, setHistory] = useState<{
    entity: string;
    id: string;
    code: string;
    kind: "cable" | "switch";
  } | null>(null);
  // Item details popups, opened by clicking a row's code.
  const [detailsCable, setDetailsCable] = useState<string | null>(null);
  const [detailsSwitch, setDetailsSwitch] = useState<string | null>(null);
  // Offered after a status change on a cable/switch (task template prompt).
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);

  const setWaived = async (
    kind: "cable" | "switch",
    row: TvCable | Switch,
    waived: boolean,
  ) => {
    try {
      if (kind === "cable") await updateCable({ id: row._id, waived });
      else await updateSwitch({ id: row._id, waived });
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
  const [switchOpen, setSwitchOpen] = useState(false);
  const [editSwitch, setEditSwitch] = useState<Switch | null>(null);
  const [cableForm, setCableForm] = useState({
    clientId: "",
    cabinetId: "",
    code: "",
    price: "",
    priceMode: "official" as "official" | "fixed" | "percent",
    percentOf: "",
    status: "active",
  });
  const [switchForm, setSwitchForm] = useState({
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
    return fromCatalog;
  }, [settings?.switchTypes, switches]);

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
      clientId: c.clientId,
      cabinetId: c.cabinetId,
      code: c.code,
      price: c.price !== undefined ? (c.price / 100).toFixed(2) : "",
      priceMode: (c.priceMode ?? "official") as "official" | "fixed" | "percent",
      percentOf: c.percentOf !== undefined ? String(c.percentOf) : "",
      status: c.status,
    });
    setCableOpen(true);
  };

  const openSwitchEdit = (s: Switch) => {
    setEditSwitch(s);
    setSwitchForm({
      clientId: s.clientId,
      cabinetId: s.cabinetId,
      code: s.code,
      cableCode: s.cableCode,
      type: s.type,
      billingMode: s.billingMode,
      price: s.price !== undefined ? (s.price / 100).toFixed(2) : "",
      priceMode: (s.priceMode ?? "official") as "official" | "fixed" | "percent",
      percentOf: s.percentOf !== undefined ? String(s.percentOf) : "",
      status: s.status,
    });
    setSwitchOpen(true);
  };

  const clientName = (id: string) => {
    const c = clients?.find((cl) => cl._id === id);
    return c ? `${c.name} ${c.family ?? ""}`.trim() : id;
  };
  const cabinetCode = (id: string) =>
    cabinets?.find((c) => c._id === id)?.code ?? id;

  const tvCabinets = (cabinets ?? []).filter((c) => c.kind === "tv");
  const elecCabinets = (cabinets ?? []).filter((c) => c.kind === "electricity");

  const cableColumns: Column<TvCable>[] = [
    {
      key: "code",
      header: t("Code"),
      value: (c) => c.code,
      render: (c) => (
        <button
          type="button"
          onClick={() => setDetailsCable(c._id)}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
          title={t("View cable details")}
        >
          <Cable className="size-3.5" /> {c.code}
        </button>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (c) => clientName(c.clientId),
      render: (c) => (
        <Link to={`/app/clients/${c.clientId}`} className="text-primary hover:underline">
          {clientName(c.clientId)}
        </Link>
      ),
    },
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (c) => cabinetCode(c.cabinetId),
      render: (c) => (
        <Link
          to={`/app/cabinets/${c.cabinetId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          title={t("Open cabinet details")}
        >
          <Tv className="size-3.5" /> {cabinetCode(c.cabinetId)}
        </Link>
      ),
    },
    {
      key: "price",
      header: t("Price"),
      align: "right",
      value: (c) => c.price ?? -1,
      render: (c) => {
        if (c.priceMode === "percent") {
          return (
            <span className="inline-flex items-center gap-1">
              <Badge variant="outline" className="border-0 bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300">
                {t("{percent}% of official", { percent: String(c.percentOf ?? 100) })}
              </Badge>
            </span>
          );
        }
        return c.price !== undefined ? (
          fmtMoney(c.price, settings?.currency ?? "USD")
        ) : (
          <span className="text-muted-foreground">{t("official")}</span>
        );
      },
    },
    {
      key: "status",
      header: t("Status"),
      value: (c) => c.status,
      render: (c) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge className={`border-0 ${CABLE_STATUS_STYLE[c.status]}`}>{t(c.status)}</Badge>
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
          <Button variant="ghost" size="icon" className="size-8 text-primary hover:text-primary/80" onClick={() => openCableEdit(c)} title={t("Edit cable")} aria-label={t("Edit cable")}>
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => setHistory({ entity: "tvCables", id: c._id, code: c.code, kind: "cable" })}
            title={t("History")}
            aria-label={t("View cable history")}
          >
            <History className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => setRemap({ kind: "cable", id: c._id, code: c.code, clientId: c.clientId })}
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
            onClick={() => setWaived("cable", c, !c.waived)}
            title={c.waived ? t("Remove waiver (resume billing)") : t("Waive from billing")}
            aria-label={c.waived ? t("Remove waiver from cable") : t("Waive cable from billing")}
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
        <button
          type="button"
          onClick={() => setDetailsSwitch(s._id)}
          className="inline-flex items-start gap-1.5 text-left font-mono text-xs text-primary hover:underline"
          title={t("View switch details")}
        >
          <Zap className="mt-0.5 size-3.5" />
          <span>
            {s.code}
            <span className="block font-sans text-[10px] text-muted-foreground">
              {t("cable")} {s.cableCode}
            </span>
          </span>
        </button>
      ),
    },
    {
      key: "type",
      header: t("Type"),
      value: (s) => s.type,
      render: (s) => (
        <Badge variant="secondary" className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
          {s.type}
        </Badge>
      ),
    },
    {
      key: "billingMode",
      header: t("Billing"),
      value: (s) => s.billingMode,
      render: (s) => (s.billingMode === "fixed" ? t("Fixed") : t("Consumption")),
    },
    {
      key: "client",
      header: t("Client"),
      value: (s) => clientName(s.clientId),
      render: (s) => (
        <Link to={`/app/clients/${s.clientId}`} className="text-primary hover:underline">
          {clientName(s.clientId)}
        </Link>
      ),
    },
    {
      key: "cabinet",
      header: t("Cabinet"),
      value: (s) => cabinetCode(s.cabinetId),
      render: (s) => (
        <Link
          to={`/app/cabinets/${s.cabinetId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
          title={t("Open cabinet details")}
        >
          <Zap className="size-3.5" /> {cabinetCode(s.cabinetId)}
        </Link>
      ),
    },
    {
      key: "status",
      header: t("Status"),
      value: (s) => s.status,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge className={`border-0 ${CABLE_STATUS_STYLE[s.status]}`}>{t(s.status)}</Badge>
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
      align: "right",
      render: (s) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon" className="size-8 text-primary hover:text-primary/80" onClick={() => openSwitchEdit(s)} title={t("Edit switch")} aria-label={t("Edit switch")}>
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => setHistory({ entity: "switches", id: s._id, code: s.code, kind: "switch" })}
            title={t("History")}
            aria-label={t("View switch history")}
          >
            <History className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => setRemap({ kind: "switch", id: s._id, code: s.code, clientId: s.clientId })}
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
            onClick={() => setWaived("switch", s, !s.waived)}
            title={s.waived ? t("Remove waiver (resume billing)") : t("Waive from billing")}
            aria-label={s.waived ? t("Remove waiver from switch") : t("Waive switch from billing")}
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
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Cable className="size-6 text-primary" /> {t("TV Cables & Switches")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Assign TV cables and electricity switches to clients. Prices fall back to tenant defaults.")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setCableOpen(true)}>
            <Plus className="size-4" /> {t("New TV cable")}
          </Button>
          <Button variant="outline" onClick={() => setSwitchOpen(true)}>
            <Plus className="size-4" /> {t("New switch")}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="cables">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="cables" className="gap-1.5">
              <Cable className="size-4" /> {t("TV cables")}
            </TabsTrigger>
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-4" /> {t("Switches")}
            </TabsTrigger>
          </TabsList>

          {/* New / edit cable dialog (trigger lives in the page header) */}
          <Dialog open={cableOpen} onOpenChange={(o) => { setCableOpen(o); if (!o) setEditCable(null); }}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>{editCable ? t("Edit TV cable") : t("New TV cable")}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label>{t("Client")}</Label>
                  <SearchCombobox
                    value={cableForm.clientId}
                    onValueChange={(v) => setCableForm({ ...cableForm, clientId: v })}
                    disabled={!!editCable}
                    options={(clients ?? []).map((c) => ({
                      value: c._id,
                      label: `${c.name} ${c.family ?? ""} (${c.code})`,
                    }))}
                    placeholder={t("Select client…")}
                    searchPlaceholder={t("Search client…")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("TV cabinet")}</Label>
                  <SearchCombobox
                    value={cableForm.cabinetId}
                    onValueChange={(v) => setCableForm({ ...cableForm, cabinetId: v })}
                    disabled={!!editCable}
                    options={tvCabinets.map((c) => ({
                      value: c._id,
                      label: `${c.name} (${c.code})`,
                    }))}
                    placeholder={t("Select cabinet…")}
                    searchPlaceholder={t("Search cabinet…")}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Cable code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={cableForm.code}
                      disabled={!!editCable}
                      onChange={(e) => setCableForm({ ...cableForm, code: e.target.value })}
                      placeholder="TVC-010"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Price (blank = default {default})", { default: settings ? fmtMoney(settings.defaultCablePrice, settings.currency) : "…" })}</Label>
                    <Input
                      maxLength={LIMITS.numeric}
                      value={cableForm.price}
                      onChange={(e) => setCableForm({ ...cableForm, price: e.target.value })}
                      placeholder="5.00"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Pricing")}</Label>
                    <Select
                      value={cableForm.priceMode}
                      onValueChange={(v) => setCableForm({ ...cableForm, priceMode: v as any })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="official">{t("Official price")}</SelectItem>
                        <SelectItem value="fixed">{t("Fixed override")}</SelectItem>
                        <SelectItem value="percent">{t("% of official")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {cableForm.priceMode === "percent" && (
                    <div className="space-y-1.5">
                      <Label>{t("Percent of official")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={cableForm.percentOf}
                        onChange={(e) => setCableForm({ ...cableForm, percentOf: e.target.value })}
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
                      onValueChange={(v) => setCableForm({ ...cableForm, status: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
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
                  disabled={!cableForm.clientId || !cableForm.cabinetId || !cableForm.code}
                  onClick={async () => {
                    try {
                      const price = cableForm.price
                        ? parseMoneyToCents(cableForm.price)
                        : undefined;
                      const percentOf = cableForm.percentOf ? Number(cableForm.percentOf) : undefined;
                      if (cableForm.priceMode === "percent" && (!percentOf || !Number.isInteger(percentOf))) {
                        throw new Error(t("Percent must be a whole number"));
                      }
                      if (editCable) {
                        await updateCable({
                          id: editCable._id,
                          price,
                          priceMode: cableForm.priceMode,
                          percentOf,
                          status: cableForm.status as any,
                        });
                        toast.success(t("Cable updated"));
                        if (cableForm.status !== editCable.status && user?.tenantId) {
                          setTaskCtx({
                            entityLabel: `${t("TV cable")} ${cableForm.code}`,
                            status: cableForm.status,
                            zone: cabinets?.find((cab) => cab._id === editCable.cabinetId)?.zone,
                            tenantId: user.tenantId as string,
                          });
                        }
                      } else {
                        await createCable({
                          clientId: cableForm.clientId as any,
                          cabinetId: cableForm.cabinetId as any,
                          code: cableForm.code,
                          price,
                          priceMode: cableForm.priceMode,
                          percentOf,
                        });
                        toast.success(t("TV cable created"));
                      }
                      setCableOpen(false);
                      setEditCable(null);
                      setCableForm({ clientId: "", cabinetId: "", code: "", price: "", priceMode: "official", percentOf: "", status: "active" });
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
          <Dialog open={switchOpen} onOpenChange={(o) => { setSwitchOpen(o); if (!o) setEditSwitch(null); }}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>{editSwitch ? t("Edit switch") : t("New electricity switch")}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Client")}</Label>
                    <SearchCombobox
                      value={switchForm.clientId}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, clientId: v })}
                      disabled={!!editSwitch}
                      options={(clients ?? []).map((c) => ({
                        value: c._id,
                        label: `${c.name} ${c.family ?? ""} (${c.code})`,
                      }))}
                      placeholder={t("Select client…")}
                      searchPlaceholder={t("Search client…")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Electricity cabinet")}</Label>
                    <SearchCombobox
                      value={switchForm.cabinetId}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, cabinetId: v })}
                      disabled={!!editSwitch}
                      options={elecCabinets.map((c) => ({
                        value: c._id,
                        label: `${c.name} (${c.code})`,
                      }))}
                      placeholder={t("Select cabinet…")}
                      searchPlaceholder={t("Search cabinet…")}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Switch code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={switchForm.code}
                      disabled={!!editSwitch}
                      onChange={(e) => setSwitchForm({ ...switchForm, code: e.target.value })}
                      placeholder="SW-010"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Cable code")}</Label>
                    <Input
                      maxLength={LIMITS.code}
                      value={switchForm.cableCode}
                      onChange={(e) => setSwitchForm({ ...switchForm, cableCode: e.target.value })}
                      placeholder="ELC-A1"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Type")}</Label>
                    <Select
                      value={switchForm.type || undefined}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, type: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("Select type…")} />
                      </SelectTrigger>
                      <SelectContent>
                        {switchTypeOptions.map((ty) => (
                          <SelectItem key={ty} value={ty}>{ty}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("Billing")}</Label>
                    <Select
                      value={switchForm.billingMode}
                      onValueChange={(v) =>
                        setSwitchForm({ ...switchForm, billingMode: v as "fixed" | "consumption" })
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="fixed">{t("Fixed sum")}</SelectItem>
                        <SelectItem value="consumption">{t("By consumption")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {switchForm.billingMode === "fixed" && (
                  <div className="space-y-1.5">
                    <Label>{t("Fixed price (blank = type default)")}</Label>
                    <Input
                      maxLength={LIMITS.numeric}
                      value={switchForm.price}
                      onChange={(e) => setSwitchForm({ ...switchForm, price: e.target.value })}
                      placeholder="3.00"
                    />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("Pricing")}</Label>
                    <Select
                      value={switchForm.priceMode}
                      onValueChange={(v) => setSwitchForm({ ...switchForm, priceMode: v as any })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="official">{t("Official price")}</SelectItem>
                        <SelectItem value="fixed">{t("Fixed override")}</SelectItem>
                        <SelectItem value="percent">{t("% of official")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {switchForm.priceMode === "percent" && (
                    <div className="space-y-1.5">
                      <Label>{t("Percent of official")}</Label>
                      <Input
                        maxLength={LIMITS.numeric}
                        value={switchForm.percentOf}
                        onChange={(e) => setSwitchForm({ ...switchForm, percentOf: e.target.value })}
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
                      onValueChange={(v) => setSwitchForm({ ...switchForm, status: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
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
                    !switchForm.clientId || !switchForm.cabinetId || !switchForm.code || !switchForm.cableCode || !switchForm.type
                  }
                  onClick={async () => {
                    try {
                      const price = switchForm.price
                        ? parseMoneyToCents(switchForm.price)
                        : undefined;
                      const percentOf = switchForm.percentOf ? Number(switchForm.percentOf) : undefined;
                      if (switchForm.priceMode === "percent" && (!percentOf || !Number.isInteger(percentOf))) {
                        throw new Error("Percent must be a whole number");
                      }
                      if (editSwitch) {
                        await updateSwitch({
                          id: editSwitch._id,
                          cableCode: switchForm.cableCode,
                          type: switchForm.type as any,
                          billingMode: switchForm.billingMode,
                          price,
                          priceMode: switchForm.priceMode,
                          percentOf,
                          status: switchForm.status as any,
                        });
                        toast.success(t("Switch updated"));
                        if (switchForm.status !== editSwitch.status && user?.tenantId) {
                          setTaskCtx({
                            entityLabel: `${t("Switch")} ${switchForm.code}`,
                            status: switchForm.status,
                            zone: cabinets?.find((cab) => cab._id === editSwitch.cabinetId)?.zone,
                            tenantId: user.tenantId as string,
                          });
                        }
                      } else {
                        await createSwitch({
                          clientId: switchForm.clientId as any,
                          cabinetId: switchForm.cabinetId as any,
                          code: switchForm.code,
                          cableCode: switchForm.cableCode,
                          type: switchForm.type as any,
                          billingMode: switchForm.billingMode,
                          price,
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

        <TabsContent value="cables" className="mt-4">
          {!cables ? (
            <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
          ) : (
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <DataTable
                columns={cableColumns}
                rows={cables}
                rowKey={(c) => c._id}
                pageSize={10}
                searchPlaceholder={t("Search cable, client, cabinet…")}
                filters={[
                  {
                    key: "status",
                    label: t("Status"),
                    options: ["active", "suspended", "archived"].map((s) => ({ value: s, label: t(s) })),
                    match: (c, v) => c.status === v,
                  },
                ]}
                emptyState={
                  <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Cable className="size-6" />
                    {t("No TV cables yet.")}
                  </span>
                }
              />
            </div>
          )}
        </TabsContent>

        <TabsContent value="switches" className="mt-4">
          {!switches ? (
            <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
          ) : (
            <div className="rounded-2xl border bg-card p-4 shadow-sm">
              <DataTable
                columns={switchColumns}
                rows={switches}
                rowKey={(s) => s._id}
                pageSize={10}
                searchPlaceholder={t("Search switch, client, cabinet…")}
                filters={[
                  {
                    key: "type",
                    label: t("Type"),
                    options: switchTypeOptions.map((ty) => ({ value: ty, label: ty })),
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
                    options: ["active", "suspended", "archived"].map((s2) => ({ value: s2, label: t(s2) })),
                    match: (s, v) => s.status === v,
                  },
                ]}
                emptyState={
                  <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                    <Zap className="size-6" />
                    {t("No switches yet.")}
                  </span>
                }
              />
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Item change history dialog */}
      <Dialog
        open={history !== null}
        onOpenChange={(o) => {
          if (!o) setHistory(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {history?.kind === "cable" ? (
                <Cable className="size-5 text-sky-600 dark:text-sky-300" />
              ) : (
                <Zap className="size-5 text-amber-600 dark:text-amber-300" />
              )}
              {t("History")} — {history?.code}
            </DialogTitle>
            <DialogDescription>
              {t("Every change recorded for this {kind}.", { kind: history?.kind === "cable" ? t("TV cable") : t("switch") })}
            </DialogDescription>
          </DialogHeader>
          {history && (
            <HistoryTimeline
              entity={history.entity}
              entityId={history.id}
              title={t("Changes")}
              className="border-none shadow-none"
            />
          )}
        </DialogContent>
      </Dialog>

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
              <Link2 className="size-5 text-primary" /> {t("Move {kind} {code}", { kind: remap?.kind ?? "", code: remap?.code ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {t("Choose the client who will be billed for this {kind}. Its cabinet stays the same.", { kind: remap?.kind ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>{t("New client")}</Label>
            <SearchCombobox
              value={remapClientId}
              onValueChange={setRemapClientId}
              options={(clients ?? [])
                .filter((c) => remap === null || c._id !== remap.clientId)
                .map((c) => ({
                  value: c._id,
                  label: `${c.name} ${c.family ?? ""}`.trim(),
                  hint: c.code,
                }))}
              placeholder={t("Select client…")}
              searchPlaceholder={t("Search client…")}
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
                  if (remap.kind === "cable") {
                    await updateCable({ id: remap.id as any, clientId: remapClientId as any });
                  } else {
                    await updateSwitch({ id: remap.id as any, clientId: remapClientId as any });
                  }
                  toast.success(t("{code} moved to {name}", { code: remap.code, name: clientName(remapClientId) }));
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

      {/* Item details popups (opened by clicking a code) */}
      <CableDetailsDialog
        cableId={detailsCable}
        open={detailsCable !== null}
        onOpenChange={(o) => !o && setDetailsCable(null)}
      />
      <SwitchDetailsDialog
        switchId={detailsSwitch}
        open={detailsSwitch !== null}
        onOpenChange={(o) => !o && setDetailsSwitch(null)}
      />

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
