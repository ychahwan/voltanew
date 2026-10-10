import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useParams, Link } from "react-router";
import { useState, useMemo, useRef } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  ArrowLeft,
  BadgePercent,
  Cable,
  Camera,
  Gauge,
  GitFork,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Radio,
  Search,
  Trash2,
  Tv,
  Upload,
  UploadCloud,
  Users,
  Zap,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CabinetTree } from "@/components/CabinetTree";
import { CabinetNetworkSheet } from "@/components/CabinetNetworkSheet";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { SwitchDetailsDialog } from "@/components/SwitchDetailsDialog";
import { StatusTaskPrompt, type StatusTaskContext } from "@/components/StatusTaskPrompt";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MONTH_NAMES, fmtMoney } from "@/lib/format";
import { switchTypeLabels } from "@/lib/switch-types";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Detail = any;

function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  const style: Record<string, string> = {
    operational: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    maintenance: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    offline: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
    active: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    suspended: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    archived: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
    pending: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    processing: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    done: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    failed: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${style[status] ?? "bg-muted text-muted-foreground"}`}
    >
      {t(status)}
    </span>
  );
}

export default function CabinetDetail() {
  const { t } = useLanguage();
  const { id } = useParams();
  const { user } = useAuth();
  const canManageNetwork =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const data = useQuery(api.cabinets.detail, { id: id as any }) as Detail | undefined;
  const clients = useQuery(api.clients.list, {}) as
    | { _id: string; name: string; family?: string; code: string }[]
    | undefined;
  // All cabinets — powers the connected-topology graph tab.
  const allCabinets = useQuery(api.cabinets.list, {}) as
    | ({
        _id: string;
        kind: "tv" | "electricity";
        name: string;
        code: string;
        zone?: string;
        parentCabinetId?: string;
        status: "operational" | "maintenance" | "offline";
      }[])
    | undefined;
  const allCables = useQuery(
    api.network.listTvCables,
    canManageNetwork ? {} : "skip",
  ) as { _id: string; code: string; clientId: string; cabinetId: string; status: string }[] | undefined;
  const allSwitches = useQuery(
    api.network.listSwitches,
    canManageNetwork ? {} : "skip",
  ) as { _id: string; code: string; type: string; clientId: string; cabinetId: string; status: string }[] | undefined;

  // Per-cabinet count of switches that are not functioning (suspended only —
  // archived switches are removed from service, not faults). Drives the red
  // alert icons in the topology graph.
  const downSwitchesByCabinet = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of allSwitches ?? []) {
      if (s.status === "suspended") {
        m.set(s.cabinetId, (m.get(s.cabinetId) ?? 0) + 1);
      }
    }
    return m;
  }, [allSwitches]);
  const treeCabinets = useMemo(
    () =>
      (allCabinets ?? []).map((c) => ({
        ...c,
        alertSwitches: downSwitchesByCabinet.get(c._id) ?? 0,
      })),
    [allCabinets, downSwitchesByCabinet],
  );
  const createCable = useMutation(api.network.createTvCable);
  const createSwitchMut = useMutation(api.network.createSwitch);
  const updateCable = useMutation(api.network.updateTvCable);
  const updateSwitchMut = useMutation(api.network.updateSwitch);
  const setPhoto = useMutation(api.cabinets.setPhoto);
  const clearPhotoMut = useMutation(api.cabinets.clearPhoto);
  const generateUploadUrl = useMutation(api.aiReading.generateUploadUrl);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  const onPhotoPicked = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error(t("Please choose an image file"));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error(t("Image must be 15 MB or smaller"));
      return;
    }
    setPhotoBusy(true);
    try {
      // Browser → Convex storage directly, then attach the storage id.
      const url = await generateUploadUrl({});
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!res.ok) throw new Error(t("Image upload failed"));
      const { storageId } = (await res.json()) as { storageId: string };
      await setPhoto({ id: id as any, storageId: storageId as any });
      toast.success(t("Photo updated"));
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to upload photo")));
    } finally {
      setPhotoBusy(false);
    }
  };

  const onPhotoRemoved = async () => {
    setPhotoBusy(true);
    try {
      await clearPhotoMut({ id: id as any });
      toast.success(t("Photo removed"));
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to remove photo")));
    } finally {
      setPhotoBusy(false);
    }
  };

  const [addCableOpen, setAddCableOpen] = useState(false);
  const [addSwitchOpen, setAddSwitchOpen] = useState(false);
  const [mapKind, setMapKind] = useState<"cable" | "switch" | null>(null);
  // Cabinet network sheet is no longer opened from the topology tab —
  // connected cabinets just highlight/locate (click-through sheet removed).
  const [sheetCabinetId, setSheetCabinetId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // New-cable form
  const [ncClientId, setNcClientId] = useState("");
  const [ncCode, setNcCode] = useState("");
  const [ncPrice, setNcPrice] = useState("");
  const [ncMode, setNcMode] = useState("official");
  const [ncPercent, setNcPercent] = useState("");
  // New-switch form
  const [nsClientId, setNsClientId] = useState("");
  const [nsCode, setNsCode] = useState("");
  const [nsCableCode, setNsCableCode] = useState("");
  const [nsType, setNsType] = useState("10A");
  const [nsMode, setNsMode] = useState("fixed");
  const [nsPrice, setNsPrice] = useState("");
  const [nsPriceMode, setNsPriceMode] = useState("official");
  const [nsPercent, setNsPercent] = useState("");
  const [busy, setBusy] = useState(false);
  const [mapSearch, setMapSearch] = useState("");
  const [selectedSwitch, setSelectedSwitch] = useState<string | null>(null);

  const settings = useQuery(api.settings.get, {});
  const currency = settings?.currency ?? "USD";

  // Type options from the tenant's catalog (Settings → Electricity), plus any
  // label still present on this cabinet's switches so old rows stay editable
  // (same rule as the Network page's editor).
  const switchTypeOptions = useMemo(() => {
    const fromCatalog = switchTypeLabels(settings?.switchTypes ?? []);
    const seen = new Set<string>(fromCatalog);
    for (const s of data?.switches ?? []) {
      if (!seen.has(s.type)) {
        seen.add(s.type);
        fromCatalog.push(s.type);
      }
    }
    return fromCatalog;
  }, [settings?.switchTypes, data?.switches]);

  // Items attached to OTHER cabinets, for the map-into-this-cabinet dialog.
  // Must live above the early returns: hooks can never run conditionally.
  const removeSwitch = useMutation(api.network.removeSwitch);
  // After a status change, offer the follow-up task (same flow as Network).
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);
  const cabId = data?.cabinet?._id;
  const mapItems = useMemo(() => {
    if (mapKind === null || !cabId) return [];
    const source =
      mapKind === "cable"
        ? (allCables ?? []).map((c) => ({ id: c._id, code: c.code, meta: t("TV cable") }))
        : (allSwitches ?? []).map((s) => ({ id: s._id, code: s.code, meta: s.type }));
    const others =
      mapKind === "cable"
        ? source.filter((i) => (allCables ?? []).find((c) => c._id === i.id)?.cabinetId !== cabId)
        : source.filter((i) => (allSwitches ?? []).find((s) => s._id === i.id)?.cabinetId !== cabId);
    const q = mapSearch.trim().toLowerCase();
    const filtered = q ? others.filter((i) => i.code.toLowerCase().includes(q) || i.meta.toLowerCase().includes(q)) : others;
    return filtered.slice(0, 30);
  }, [mapKind, allCables, allSwitches, cabId, mapSearch, t]);

  if (data === undefined) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Radio className="mr-2 size-5 animate-pulse" /> {t("Loading cabinet…")}
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("Cabinet not found.")}</p>
        <Button asChild variant="outline">
          <Link to="/app/cabinets">
            <ArrowLeft className="mr-2 size-4" /> {t("Back to cabinets")}
          </Link>
        </Button>
      </div>
    );
  }

  const cab = data.cabinet;

  const clientOptions = (clients ?? []).map((cl) => ({
    value: cl._id,
    label: `${cl.name} ${cl.family ?? ""}`.trim(),
    hint: cl.code,
  }));

  const submitNewCable = async () => {
    if (!ncClientId || !ncCode.trim()) {
      toast.error(t("Client and cable code are required"));
      return;
    }
    setBusy(true);
    try {
      await createCable({
        clientId: ncClientId as any,
        cabinetId: cab._id,
        code: ncCode,
        price: ncPrice ? Number(ncPrice) : undefined,
        priceMode: ncMode as any,
        percentOf: ncMode === "percent" ? Number(ncPercent) : undefined,
      });
      toast.success(t("Cable {code} added", { code: ncCode.toUpperCase() }));
      setAddCableOpen(false);
      setNcClientId("");
      setNcCode("");
      setNcPrice("");
    } catch (e) {
      toast.error(friendlyError(e, t("Could not add cable")));
    } finally {
      setBusy(false);
    }
  };

  const submitNewSwitch = async () => {
    if (!nsClientId || !nsCode.trim() || !nsCableCode.trim()) {
      toast.error(t("Client, switch code and cable code are required"));
      return;
    }
    setBusy(true);
    try {
      await createSwitchMut({
        clientId: nsClientId as any,
        cabinetId: cab._id,
        code: nsCode,
        cableCode: nsCableCode,
        type: nsType as any,
        billingMode: nsMode as "fixed" | "consumption",
        price: nsPrice ? Number(nsPrice) : undefined,
        priceMode: nsPriceMode as any,
        percentOf: nsPriceMode === "percent" ? Number(nsPercent) : undefined,
      });
      toast.success(t("Switch {code} added", { code: nsCode.toUpperCase() }));
      setAddSwitchOpen(false);
      setNsClientId("");
      setNsCode("");
      setNsCableCode("");
      setNsPrice("");
    } catch (e) {
      toast.error(friendlyError(e, t("Could not add switch")));
    } finally {
      setBusy(false);
    }
  };

  const mapExisting = async (itemId: string, kind: "cable" | "switch") => {
    try {
      if (kind === "cable") await updateCable({ id: itemId as any, cabinetId: cab._id });
      else await updateSwitchMut({ id: itemId as any, cabinetId: cab._id });
      toast.success(t("Attached to this cabinet"));
      setMapKind(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Mapping failed")));
    }
  };

  const switchCols: Column<Detail>[] = [
    { key: "code", header: t("Switch"), value: (s) => s.code, render: (s) => <button type="button" onClick={() => setSelectedSwitch(s._id)} className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline" title={t("View switch details")}><Zap className="size-3.5" /> {s.code}</button> },
    { key: "type", header: t("Type"), value: (s) => s.type, render: (s) => <Badge className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">{s.type}</Badge> },
    { key: "client", header: t("Client"), value: (s) => s.clientName, render: (s) => <Link className="text-primary hover:underline" to={`/app/clients/${s.clientId}`}>{s.clientName} <span className="text-muted-foreground">{s.clientCode}</span></Link> },
    { key: "billing", header: t("Billing"), value: (s) => s.billingMode, render: (s) => (s.billingMode === "consumption" ? t("Per kWh") : t("Fixed")) },
    { key: "cable", header: t("Cable code"), value: (s) => s.cableCode, render: (s) => <span className="font-mono text-xs">{s.cableCode}</span> },
    {
      key: "latest",
      header: t("Latest reading"),
      value: (s) => (s.latestReading ? s.latestReading.currValue : -1),
      render: (s) =>
        s.latestReading ? (
          <span className="flex items-center justify-end gap-2">
            <span>{s.latestReading.currValue.toLocaleString()}</span>
            <span className="text-xs text-muted-foreground">
              ({MONTH_NAMES[s.latestReading.month - 1].slice(0, 3)} {s.latestReading.year} · {s.latestReading.kwh} kWh)
            </span>
            {s.latestReading.via === "ai" && (
              <span className="inline-flex items-center gap-0.5 text-xs text-violet-600 dark:text-violet-300">
                <Zap className="size-3" /> AI
              </span>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
      align: "right",
    },
    { key: "status", header: t("Status"), value: (s) => `${s.status}${s.waived ? " (waived)" : ""}`, render: (s) => <span className="inline-flex items-center gap-1.5"><StatusBadge status={s.status} />{s.waived && <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"><BadgePercent className="size-3" /> {t("waived")}</Badge>}</span> },
    { key: "latest", header: t("Latest reading"), value: (s) => (s.latestReading ? s.latestReading.currValue : -1), render: (s) =>
        s.latestReading ? (
          <span className="flex items-center justify-end gap-2">
            <span>{s.latestReading.currValue.toLocaleString()}</span>
            <span className="hidden text-xs text-muted-foreground lg:inline">
              ({MONTH_NAMES[s.latestReading.month - 1].slice(0, 3)} {s.latestReading.year} · {s.latestReading.kwh} kWh)
            </span>
            {s.latestReading.via === "ai" && (
              <span className="inline-flex items-center gap-0.5 text-xs text-violet-600 dark:text-violet-300">
                <Zap className="size-3" /> AI
              </span>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
      align: "right" as const,
    },
    ...(canManageNetwork
      ? [
          {
            key: "actions",
            header: t("Actions"),
            sortable: false,
            align: "right" as const,
            render: (s: Detail) => (
              <div className="flex items-center justify-end gap-0.5">
                <Button variant="ghost" size="sm" className="size-8 p-0 text-primary hover:text-primary/80" onClick={() => setSelectedSwitch(s._id)} title={t("Edit switch")} aria-label={t("Edit switch {code}", { code: s.code })}>
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={s.waived ? "size-8 p-0 text-violet-600 dark:text-violet-300" : "size-8 p-0 text-muted-foreground hover:text-foreground"}
                  onClick={async () => {
                    try {
                      await updateSwitchMut({ id: s._id as any, waived: !s.waived });
                      toast.success(
                        !s.waived
                          ? t("{code} waived — excluded from billing", { code: s.code })
                          : t("{code} back on normal billing", { code: s.code }),
                      );
                    } catch (e) {
                      toast.error(friendlyError(e, t("Update failed")));
                    }
                  }}
                  title={s.waived ? t("Remove waiver (resume billing)") : t("Waive from billing")}
                  aria-label={s.waived ? t("Remove waiver from switch {code}", { code: s.code }) : t("Waive switch {code} from billing", { code: s.code })}
                >
                  <BadgePercent className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-muted-foreground hover:text-foreground"
                  onClick={async () => {
                    const next = s.status === "active" ? "suspended" : "active";
                    try {
                      await updateSwitchMut({ id: s._id as any, status: next });
                      toast.success(t("{code} {state}", { code: s.code, state: next === "active" ? t("enabled") : t("disabled") }));
                      setTaskCtx({
                        entityLabel: `${t("Switch")} ${s.code}`,
                        status: next,
                        zone: cab.zone,
                        tenantId: user?.tenantId as string,
                      });
                    } catch (e) {
                      toast.error(friendlyError(e, t("Update failed")));
                    }
                  }}
                  title={s.status === "active" ? t("Disable switch") : t("Enable switch")}
                  aria-label={s.status === "active" ? t("Disable switch {code}", { code: s.code }) : t("Enable switch {code}", { code: s.code })}
                >
                  {s.status === "active" ? <PowerOff className="size-3.5" /> : <Power className="size-3.5" />}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-destructive hover:text-destructive"
                  onClick={async () => {
                    if (!confirm(t("Delete {code}? It archives automatically if it has readings.", { code: s.code }))) return;
                    try {
                      await removeSwitch({ id: s._id as any });
                      toast.success(t("Switch removed"));
                    } catch (e) {
                      toast.error(friendlyError(e, t("Failed")));
                    }
                  }}
                  title={t("Delete switch (archives if it has readings)")}
                  aria-label={t("Delete switch {code}", { code: s.code })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const cableCols: Column<Detail>[] = [
    { key: "code", header: t("Cable"), value: (c) => c.code, render: (c) => <span className="font-mono text-xs">{c.code}</span> },
    { key: "client", header: t("Client"), value: (c) => c.clientName, render: (c) => <Link className="text-primary hover:underline" to={`/app/clients/${c.clientId}`}>{c.clientName}</Link> },
    { key: "status", header: t("Status"), value: (c) => `${c.status}${c.waived ? " (waived)" : ""}`, render: (c) => <span className="inline-flex items-center gap-1.5"><StatusBadge status={c.status} />{c.waived && <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"><BadgePercent className="size-3" /> {t("waived")}</Badge>}</span> },
    ...(canManageNetwork
      ? [
          {
            key: "actions",
            header: t("Actions"),
            sortable: false,
            align: "right" as const,
            render: (c: Detail) => (
              <div className="flex items-center justify-end gap-0.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className={c.waived ? "size-8 p-0 text-violet-600 dark:text-violet-300" : "size-8 p-0 text-muted-foreground hover:text-foreground"}
                  onClick={async () => {
                    try {
                      await updateCable({ id: c._id as any, waived: !c.waived });
                      toast.success(
                        !c.waived
                          ? t("{code} waived — excluded from billing", { code: c.code })
                          : t("{code} back on normal billing", { code: c.code }),
                      );
                    } catch (e) {
                      toast.error(friendlyError(e, t("Update failed")));
                    }
                  }}
                  title={c.waived ? t("Remove waiver (resume billing)") : t("Waive from billing")}
                  aria-label={c.waived ? t("Remove waiver from cable {code}", { code: c.code }) : t("Waive cable {code} from billing", { code: c.code })}
                >
                  <BadgePercent className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-muted-foreground hover:text-foreground"
                  onClick={async () => {
                    const next = c.status === "active" ? "suspended" : "active";
                    try {
                      await updateCable({ id: c._id as any, status: next });
                      toast.success(t("{code} {state}", { code: c.code, state: next === "active" ? t("enabled") : t("disabled") }));
                      setTaskCtx({
                        entityLabel: `${t("TV cable")} ${c.code}`,
                        status: next,
                        zone: cab.zone,
                        tenantId: user?.tenantId as string,
                      });
                    } catch (e) {
                      toast.error(friendlyError(e, t("Update failed")));
                    }
                  }}
                  title={c.status === "active" ? t("Disable cable") : t("Enable cable")}
                  aria-label={c.status === "active" ? t("Disable cable {code}", { code: c.code }) : t("Enable cable {code}", { code: c.code })}
                >
                  {c.status === "active" ? <PowerOff className="size-3.5" /> : <Power className="size-3.5" />}
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const uploadCols: Column<Detail>[] = [
    { key: "period", header: t("Period"), value: (u) => `${u.year}-${String(u.month).padStart(2, "0")}`, render: (u) => `${MONTH_NAMES[u.month - 1]} ${u.year}` },
    {
      key: "image",
      header: t("Photo"),
      sortable: false,
      render: (u) =>
        u.imageUrl ? (
          <a href={u.imageUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            <span className="inline-flex items-center gap-1"><Camera className="size-3.5" /> {t("View")}</span>
          </a>
        ) : (
          "—"
        ),
    },
    { key: "readings", header: t("Readings created"), align: "right", value: (u) => u.readingsCreated ?? 0, render: (u) => u.readingsCreated ?? 0 },
    { key: "status", header: t("AI status"), value: (u) => u.status, render: (u) => <StatusBadge status={u.status} /> },
    { key: "error", header: t("Note"), sortable: false, render: (u) => <span className="text-xs text-muted-foreground">{u.error ?? ""}</span> },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon">
          <Link to="/app/cabinets" aria-label={t("Back to cabinets")}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Radio className="size-6 text-primary" />
            {cab.name}
          </h1>
          <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground">
            <span className="font-mono">{cab.code}</span>
            <Badge variant="outline" className="gap-1">
              {cab.kind === "tv" ? <Tv className="size-3" /> : <Zap className="size-3" />}
              {cab.kind === "tv" ? t("TV") : t("Electricity")}
            </Badge>
            <StatusBadge status={cab.status} />
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="card-layered md:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-primary" /> {t("Location")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{cab.location}</p>
            {cab.gpsLat != null && cab.gpsLng != null && (
              <p className="text-xs text-muted-foreground">
                {t("GPS:")} {cab.gpsLat.toFixed(5)}, {cab.gpsLng.toFixed(5)}
              </p>
            )}
            <Separator className="my-3" />
            <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              {cab.kind === "tv" ? (
                <span className="flex items-center gap-1.5">
                  <Cable className="size-3.5" /> {t("{count} cable(s)", { count: data.counts.cables })}
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Zap className="size-3.5" /> {t("{count} switch(es)", { count: data.counts.switches })}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <Users className="size-3.5" /> {t("{count} client(s)", { count: data.counts.clients })}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="card-layered overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Camera className="size-4 text-primary" /> {t("Cabinet photo")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {cab.photoUrl ? (
              <img
                src={cab.photoUrl}
                alt={t("{name} photo", { name: cab.name })}
                className="max-h-40 w-full rounded-lg border object-cover"
              />
            ) : (
              <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground">
                <Camera className="size-5" />
                {t("No photo yet")}
              </div>
            )}
            {canManageNetwork && (
              <div className="flex items-center justify-end gap-2">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void onPhotoPicked(f);
                    e.target.value = "";
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={photoBusy}
                  onClick={() => photoInputRef.current?.click()}
                >
                  <Upload className="mr-1 size-3.5" />
                  {photoBusy ? t("Uploading…") : cab.photoUrl ? t("Replace") : t("Upload")}
                </Button>
                {cab.photoUrl && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    disabled={photoBusy}
                    onClick={() => void onPhotoRemoved()}
                  >
                    {t("Remove")}
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tabs follow the cabinet kind: electricity → switches + AI meter
          photos; TV → cables only. */}
      <Tabs defaultValue={cab.kind === "tv" ? "cables" : "switches"}>
        <TabsList>
          {cab.kind === "electricity" && (
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-4" /> {t("Switches")} ({data.switches.length})
            </TabsTrigger>
          )}
          {cab.kind === "tv" && (
            <TabsTrigger value="cables" className="gap-1.5">
              <Cable className="size-4" /> {t("Cables")} ({data.cables.length})
            </TabsTrigger>
          )}
          {cab.kind === "electricity" && (
            <TabsTrigger value="uploads" className="gap-1.5">
              <UploadCloud className="size-4" /> {t("AI meter photos")} ({data.uploads.length})
            </TabsTrigger>
          )}
          <TabsTrigger value="connected" className="gap-1.5">
            <GitFork className="size-4" /> {t("Connected cabinets")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="connected" className="mt-4">
          <Card className="card-layered rounded-2xl">
            <CardContent className="p-4">
              {allCabinets === undefined ? (
                <p className="text-sm text-muted-foreground">{t("Loading topology…")}</p>
              ) : (
                <CabinetTree
                  cabinets={treeCabinets}
                  focusCabinetId={cab._id}
                  focusMode
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>
        {cab.kind === "electricity" && (
          <TabsContent value="switches" className="mt-4 space-y-3">
            {canManageNetwork && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setMapKind("switch")}>
                  <Link2 className="mr-1.5 size-4" /> {t("Map existing")}
                </Button>
                <Button size="sm" onClick={() => setAddSwitchOpen(true)}>
                  <Plus className="mr-1.5 size-4" /> {t("New switch")}
                </Button>
              </div>
            )}
            <DataTable
              columns={switchCols}
              rows={data.switches}
              rowKey={(s) => s._id}
              pageSize={8}
              emptyState={
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Gauge className="size-4" /> {t("No switches attached to this cabinet")}
                </span>
              }
            />
          </TabsContent>
        )}
        {cab.kind === "tv" && (
          <TabsContent value="cables" className="mt-4 space-y-3">
            {canManageNetwork && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setMapKind("cable")}>
                  <Link2 className="mr-1.5 size-4" /> {t("Map existing")}
                </Button>
                <Button size="sm" onClick={() => setAddCableOpen(true)}>
                  <Plus className="mr-1.5 size-4" /> {t("New cable")}
                </Button>
              </div>
            )}
            <DataTable
              columns={cableCols}
              rows={data.cables}
              rowKey={(c) => c._id}
              pageSize={8}
              emptyState={
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Cable className="size-4" /> {t("No TV cables attached to this cabinet")}
                </span>
              }
            />
          </TabsContent>
        )}
        {cab.kind === "electricity" && (
          <TabsContent value="uploads" className="mt-4">
            <DataTable
              columns={uploadCols}
              rows={data.uploads}
              rowKey={(u) => u._id}
              pageSize={8}
              emptyState={
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <UploadCloud className="size-4" /> {t("No meter photos uploaded for this cabinet")}
                </span>
              }
            />
          </TabsContent>
        )}
      </Tabs>

      {/* Full change history for this cabinet */}
      <HistoryTimeline entity="cabinets" entityId={cab._id} title={t("Cabinet history")} />

      {/* Switch details popup (admins + office operators get an edit form) */}
      <SwitchDetailsDialog
        switchId={selectedSwitch}
        open={selectedSwitch !== null}
        canManage={canManageNetwork}
        typeOptions={switchTypeOptions}
        currency={currency}
        onOpenChange={(o) => {
          if (!o) setSelectedSwitch(null);
        }}
      />

      {/* After a status change, offer to create the follow-up task */}
      <StatusTaskPrompt
        ctx={taskCtx}
        onOpenChange={(o) => {
          if (!o) setTaskCtx(null);
        }}
      />

      {/* Add cable dialog */}
      <Dialog open={addCableOpen} onOpenChange={setAddCableOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cable className="size-5 text-sky-600 dark:text-sky-300" /> {t("New TV cable in {name}", { name: cab.name })}
            </DialogTitle>
            <DialogDescription>
              {t("The cable will be attached to this TV cabinet and billed to the selected client.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("Client")}</Label>
              <SearchCombobox
                value={ncClientId}
                onValueChange={setNcClientId}
                options={clientOptions}
                placeholder={t("Select client…")}
                searchPlaceholder={t("Search client…")}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t("Cable code")}</Label>
              <Input maxLength={LIMITS.code} value={ncCode} onChange={(e) => setNcCode(e.target.value)} placeholder={t("e.g. TV-014")} />
            </div>
            <div className="space-y-1.5">
              <Label>{t("Monthly price override ({currency})", { currency })}</Label>
              <Input maxLength={LIMITS.numeric} value={ncPrice} onChange={(e) => setNcPrice(e.target.value)} placeholder={t("Default: {money}", { money: fmtMoney(settings?.defaultCablePrice ?? 0, currency) })} inputMode="decimal" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Pricing")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={ncMode}
                  onChange={(e) => setNcMode(e.target.value)}
                >
                  <option value="official">{t("Official price")}</option>
                  <option value="fixed">{t("Fixed override")}</option>
                  <option value="percent">{t("% of official")}</option>
                </select>
              </div>
              {ncMode === "percent" && (
                <div className="space-y-1.5">
                  <Label>{t("Percent")}</Label>
                  <Input maxLength={LIMITS.numeric} value={ncPercent} onChange={(e) => setNcPercent(e.target.value)} placeholder={t("e.g. 50")} inputMode="numeric" />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddCableOpen(false)}>{t("Cancel")}</Button>
            <Button onClick={submitNewCable} disabled={busy}>{t("Add cable")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add switch dialog */}
      <Dialog open={addSwitchOpen} onOpenChange={setAddSwitchOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="size-5 text-amber-600 dark:text-amber-300" /> {t("New switch in {name}", { name: cab.name })}
            </DialogTitle>
            <DialogDescription>
              {t("The switch will be attached to this electricity cabinet and billed to the selected client.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("Client")}</Label>
              <SearchCombobox
                value={nsClientId}
                onValueChange={setNsClientId}
                options={clientOptions}
                placeholder={t("Select client…")}
                searchPlaceholder={t("Search client…")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Switch code")}</Label>
                <Input maxLength={LIMITS.code} value={nsCode} onChange={(e) => setNsCode(e.target.value)} placeholder={t("e.g. SW-201")} />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Cable code")}</Label>
                <Input maxLength={LIMITS.code} value={nsCableCode} onChange={(e) => setNsCableCode(e.target.value)} placeholder={t("e.g. CB-101")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Type")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={nsType}
                  onChange={(e) => setNsType(e.target.value)}
                >
                  {["5A", "10A", "15A", "triphase"].map((ty) => (
                    <option key={ty} value={ty}>{ty}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("Billing mode")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={nsMode}
                  onChange={(e) => setNsMode(e.target.value)}
                >
                  <option value="fixed">{t("Fixed sum")}</option>
                  <option value="consumption">{t("Per kWh")}</option>
                </select>
              </div>
            </div>
            {nsMode === "fixed" && (
              <div className="space-y-1.5">
                <Label>{t("Fixed price override ({currency})", { currency })}</Label>
                <Input maxLength={LIMITS.numeric} value={nsPrice} onChange={(e) => setNsPrice(e.target.value)} placeholder={t("Leave empty for default")} inputMode="decimal" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Pricing")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={nsPriceMode}
                  onChange={(e) => setNsPriceMode(e.target.value)}
                >
                  <option value="official">{t("Official price")}</option>
                  <option value="fixed">{t("Fixed override")}</option>
                  <option value="percent">{t("% of official")}</option>
                </select>
              </div>
              {nsPriceMode === "percent" && (
                <div className="space-y-1.5">
                  <Label>{t("Percent")}</Label>
                  <Input maxLength={LIMITS.numeric} value={nsPercent} onChange={(e) => setNsPercent(e.target.value)} placeholder={t("e.g. 50")} inputMode="numeric" />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddSwitchOpen(false)}>{t("Cancel")}</Button>
            <Button onClick={submitNewSwitch} disabled={busy}>{t("Add switch")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Map an existing cable/switch into this cabinet */}
      <Dialog open={mapKind !== null} onOpenChange={(o) => !o && setMapKind(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {mapKind === "cable" ? <Cable className="size-5 text-sky-600 dark:text-sky-300" /> : <Zap className="size-5 text-amber-600 dark:text-amber-300" />}
              {t("Map existing {kind} to {name}", { kind: mapKind === "cable" ? t("cable") : t("switch"), name: cab.name })}
            </DialogTitle>
            <DialogDescription>
              {t("Pick a {kind} attached to another {source} cabinet. It moves here; billing is unaffected.", { kind: mapKind === "cable" ? t("cable") : t("switch"), source: mapKind === "cable" ? t("TV") : t("Electricity") })}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={mapSearch} onChange={(e) => setMapSearch(e.target.value)} placeholder={t("Search by {kind} code…", { kind: mapKind ?? t("item") })} className="pl-8" autoFocus />
          </div>
          <ScrollArea className="h-64 rounded-md border">
            <div className="p-1">
              {mapItems.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted-foreground">{t("No items found")}</p>
              ) : (
                mapItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => mapExisting(item.id, mapKind!)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left hover:bg-muted"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {mapKind === "cable" ? <Cable className="size-4 shrink-0 text-sky-600 dark:text-sky-300" /> : <Zap className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />}
                      <span className="truncate font-mono text-xs font-medium">{item.code}</span>
                      <span className="text-xs text-muted-foreground">{item.meta}</span>
                    </span>
                    <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Topology click-through: all switches/cables on the clicked cabinet */}
      <CabinetNetworkSheet
        cabinetId={sheetCabinetId}
        open={sheetOpen}
        isCurrent={cab._id}
        onOpenChange={(o) => {
          setSheetOpen(o);
          if (!o) setSheetCabinetId(null);
        }}
      />
    </div>
  );
}
