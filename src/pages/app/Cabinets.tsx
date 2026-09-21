import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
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
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { DataTable, type Column } from "@/components/DataTable";
import { SearchCombobox } from "@/components/SearchCombobox";
import { StatusTaskPrompt, type StatusTaskContext } from "@/components/StatusTaskPrompt";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  ArrowDownUp,
  Banknote,
  MapPin,
  Pencil,
  PlugZap,
  Plus,
  Trash2,
  Radio,
  Tv,
  Boxes,
  Waypoints,
  Zap,
} from "lucide-react";
import { ROLES } from "@/convex/schema";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";

type Cabinet = {
  _id: any;
  kind: "tv" | "electricity";
  name: string;
  code: string;
  location: string;
  zone?: string;
  parentCabinetId?: string;
  gpsLat?: number;
  gpsLng?: number;
  status: "operational" | "maintenance" | "offline";
};

export default function Cabinets() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const role = user?.role;
  // Same guard as the backend's canManageNetwork.
  const canManageNetwork =
    role === ROLES.TENANT_ADMIN ||
    role === ROLES.PLATFORM_ADMIN ||
    role === ROLES.OFFICE_OPERATOR;
  const cabinets = useQuery(api.cabinets.list, {}) as Cabinet[] | undefined;
  const deviceCounts = useQuery(api.cabinets.deviceCounts, {}) as Record<string, number> | undefined;
  const settings = useQuery(api.settings.get, {}) as { zones?: string[] } | undefined;
  const configuredZones = settings?.zones ?? [];  const createCabinet = useMutation(api.cabinets.create);
  const updateCabinet = useMutation(api.cabinets.update);
  const removeCabinet = useMutation(api.cabinets.remove);

  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<Cabinet | null>(null);
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);
  const [form, setForm] = useState({
    kind: "tv" as "tv" | "electricity",
    name: "",
    code: "",
    location: "",
    zone: "",
    parentCabinetId: "",
    gpsLat: "",
    gpsLng: "",
  });

  const openEdit = (c: Cabinet) => {
    setEdit(c);
    setForm({
      kind: c.kind,
      name: c.name,
      code: c.code,
      location: c.location,
      zone: c.zone ?? "",
      parentCabinetId: c.parentCabinetId ?? "",
      gpsLat: c.gpsLat?.toString() ?? "",
      gpsLng: c.gpsLng?.toString() ?? "",
    });
    setOpen(true);
  };

  const submit = async () => {
    try {
      if (edit) {
        await updateCabinet({
          id: edit._id,
          name: form.name,
          location: form.location,
          zone: form.zone,
          // Empty selection = explicitly clear the upstream link (grid-fed).
          parentCabinetId: (form.parentCabinetId || null) as any,
          gpsLat: form.gpsLat ? Number(form.gpsLat) : undefined,
          gpsLng: form.gpsLng ? Number(form.gpsLng) : undefined,
          status: undefined as any,
        });
        toast.success(t("Cabinet updated"));
      } else {
        await createCabinet({
          kind: form.kind,
          name: form.name,
          code: form.code,
          location: form.location,
          zone: form.zone || undefined,
          parentCabinetId: (form.parentCabinetId || undefined) as any,
          gpsLat: form.gpsLat ? Number(form.gpsLat) : undefined,
          gpsLng: form.gpsLng ? Number(form.gpsLng) : undefined,
        });
        toast.success(t("Cabinet created"));
      }
      setOpen(false);
      setEdit(null);
      setForm({ kind: "tv", name: "", code: "", location: "", zone: "", parentCabinetId: "", gpsLat: "", gpsLng: "" });
    } catch (e) {
      toast.error(friendlyError(e, t("Failed to save cabinet")));
    }
  };

  const cycleStatus = async (c: Cabinet) => {
    const next =
      c.status === "operational"
        ? "maintenance"
        : c.status === "maintenance"
          ? "offline"
          : "operational";
    try {
      await updateCabinet({ id: c._id, status: next } as any);
      toast.success(t("Status → {status}", { status: t(next) }));
      if (user?.tenantId) {
        setTaskCtx({
          entityLabel: `${c.name} (${c.code})`,
          status: next,
          zone: c.zone,
          tenantId: user.tenantId as string,
        });
      }
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };

  const columns: Column<Cabinet>[] = [
    {
      key: "code",
      header: t("Code"),
      value: (c) => c.code,
      render: (c) => (
        <Link
          to={`/app/cabinets/${c._id}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
        >
          <Radio className="size-3.5" /> {c.code}
        </Link>
      ),
    },
    {
      key: "name",
      header: t("Name"),
      value: (c) => c.name,
      render: (c) => <span className="font-medium">{c.name}</span>,
    },
    {
      key: "kind",
      header: t("Kind"),
      value: (c) => c.kind,
      render: (c) => (
        <Badge
          variant="outline"
          className={`gap-1 ${c.kind === "tv" ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300" : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"}`}
        >
          {c.kind === "tv" ? <Tv className="size-3" /> : <Zap className="size-3" />}
          {c.kind === "tv" ? t("TV") : t("Electricity")}
        </Badge>
      ),
    },
    {
      key: "location",
      header: t("Location"),
      value: (c) => c.location,
      render: (c) => (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <MapPin className="size-3.5" /> {c.location}
        </span>
      ),
    },
    {
      key: "gps",
      header: t("GPS"),
      value: (c) => (c.gpsLat != null ? `${c.gpsLat},${c.gpsLng}` : ""),
      render: (c) =>
        c.gpsLat != null ? (
          <span className="font-mono text-xs text-muted-foreground">
            {c.gpsLat.toFixed(4)}, {c.gpsLng?.toFixed(4)}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "deviceCount",
      header: t("Devices"),
      value: (c) => deviceCounts?.[c._id] ?? 0,
      render: (c) => {
        const n = deviceCounts?.[c._id] ?? 0;
        return (
          <span
            className="inline-flex items-center gap-1.5 text-muted-foreground"
            title={t(c.kind === "tv" ? "TV cables: {n}" : "Switches: {n}", { n })}
          >
            {c.kind === "tv" ? <Tv className="size-3.5" /> : <Zap className="size-3.5" />}
            {n}
          </span>
        );
      },
    },
    {
      key: "status",
      header: t("Status"),
      value: (c) => c.status,
      render: (c) => (
        <button onClick={() => cycleStatus(c)} title={t("Click to change status")} className="cursor-pointer">
          <Badge className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}>{t(c.status)}</Badge>
        </button>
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
            onClick={() => openEdit(c)}
            title={t("View & edit cabinet")}
            aria-label={t("View & edit cabinet")}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            onClick={async () => {
              try {
                await removeCabinet({ id: c._id as any });
                toast.success(t("Cabinet removed"));
              } catch (e) {
                toast.error(friendlyError(e, t("Delete failed")));
              }
            }}
            title={t("Delete cabinet")}
            aria-label={t("Delete cabinet")}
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
            <Boxes className="size-6 text-primary" /> {t("Cabinets")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("TV and electricity distribution cabinets — click a code for the full detail view.")}
          </p>
        </div>
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setEdit(null); }}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="size-4" /> {t("New cabinet")}
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{edit ? t("Edit cabinet") : t("New cabinet")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("Kind")}</Label>
                  <Select
                    value={form.kind}
                    disabled={!!edit}
                    onValueChange={(v) => setForm({ ...form, kind: v as "tv" | "electricity" })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tv">{t("TV")}</SelectItem>
                      <SelectItem value="electricity">{t("Electricity")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("Code")}</Label>
                  <Input
                    maxLength={LIMITS.code}
                    value={form.code}
                    disabled={!!edit}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="TV-A"
                  />
                </div>
              </div>
              <div className="space-y-1.5">                  <Label>{t("Name")}</Label>
                <Input
                  maxLength={LIMITS.name}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="TV Cabinet A"
                />
              </div>
              <div className="space-y-1.5">                  <Label>{t("Location")}</Label>
                <Input
                  maxLength={LIMITS.address}
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Main street, bldg 12"
                />
              </div>
              <div className="space-y-1.5">                  <Label>{t("Zone")}</Label>
                {configuredZones.length > 0 ? (
                  <Select
                    value={form.zone || "__none__"}
                    onValueChange={(v) => setForm({ ...form, zone: v === "__none__" ? "" : v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("No zone")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t("No zone")}</SelectItem>
                      {configuredZones.map((z) => (
                        <SelectItem key={z} value={z}>{z}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    {t("No zones configured — define them in Settings → Zones.")}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>
                  {t("Connected from")} <span className="font-normal text-muted-foreground">({t("optional")})</span>
                </Label>
                <SearchCombobox
                  value={form.parentCabinetId}
                  onValueChange={(v) => setForm({ ...form, parentCabinetId: v })}
                  clearable
                  options={(cabinets ?? [])
                    .filter((c) => !edit || c._id !== edit._id)
                    .map((c) => ({
                      value: c._id,
                      label: `${c.name} (${c.code})`,
                      hint: c.kind,
                    }))}
                  placeholder={t("None — fed directly from the grid")}
                  searchPlaceholder={t("Search cabinet…")}
                />
                <p className="text-xs text-muted-foreground">
                  {t("Leave empty for a grid-fed root cabinet. Pick the cabinet that feeds this one to build the distribution tree.")}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("GPS latitude")}</Label>
                  <Input
                    maxLength={LIMITS.gps}
                    value={form.gpsLat}
                    onChange={(e) => setForm({ ...form, gpsLat: e.target.value })}
                    placeholder="33.8938"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("GPS longitude")}</Label>
                  <Input
                    maxLength={LIMITS.gps}
                    value={form.gpsLng}
                    onChange={(e) => setForm({ ...form, gpsLng: e.target.value })}
                    placeholder="35.5018"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={submit} disabled={!form.name || !form.code || !form.location}>
                {edit ? t("Save changes") : t("Create cabinet")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Tabs defaultValue="list" className="space-y-4">
        <TabsList>
          <TabsTrigger value="list" className="gap-1.5">
            <Boxes className="size-4" /> {t("All cabinets")}
          </TabsTrigger>
          <TabsTrigger value="connections" className="gap-1.5">
            <Waypoints className="size-4" /> {t("Connections")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list">
      {!cabinets ? (
        <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
      ) : (
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <DataTable
            columns={columns}
            rows={cabinets}
            rowKey={(c) => c._id}
            pageSize={10}
            searchPlaceholder={t("Search code, name, location…")}
            filters={[
              {
                key: "kind",
                label: t("Kind"),
                options: [
                  { value: "tv", label: t("TV") },
                  { value: "electricity", label: t("Electricity") },
                ],
                match: (c, v) => c.kind === v,
              },
              {
                key: "status",
                label: t("Status"),
                options: ["operational", "maintenance", "offline"].map((s) => ({ value: s, label: t(s) })),
                match: (c, v) => c.status === v,
              },
            ]}
            emptyState={
              <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <Boxes className="size-6" />
                {t("No cabinets yet. Create your first TV or electricity cabinet.")}
              </span>
            }
          />
        </div>
      )}
        </TabsContent>

        <TabsContent value="connections">
          <CabinetConnections />
        </TabsContent>
      </Tabs>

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

/**
 * Dependency view: shows which cabinets feed which (cabinet 2 connected to
 * cabinet 1 …), as cards with upstream (fed-from) and downstream (feeds)
 * links, grouped by zone.
 */
function CabinetConnections() {
  const { t } = useLanguage();
  const connections = useQuery(api.cabinets.connections, {}) as
    | {
        _id: string;
        code: string;
        name: string;
        kind: "tv" | "electricity";
        zone?: string;
        status: string;
        parentId: string | null;
        parentCode: string | null;
        parentName: string | null;
        childCount: number;
        children: { _id: string; code: string; name: string; kind: string; status: string }[];
      }[]
    | undefined;

  if (connections === undefined) {
    return <p className="text-sm text-muted-foreground">{t("Loading connections…")}</p>;
  }

  const zones = [...new Set(connections.map((c) => c.zone ?? "—"))].sort();
  const roots = connections.filter((c) => !c.parentId);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("Distribution tree — which cabinet feeds which. {count} root cabinet(s) fed directly from the grid.", { count: roots.length })}
      </p>
      {connections.every((c) => !c.parentId && c.children.length === 0) && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t("No connections defined yet — edit a cabinet and pick “Connected from” to link it to its upstream cabinet.")}
        </p>
      )}
      {zones.map((zone) => (
        <div key={zone} className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <MapPin className="size-4 text-primary" /> {zone === "—" ? t("No zone") : zone}
            <span className="font-normal text-muted-foreground">
              ({connections.filter((c) => (c.zone ?? "—") === zone).length})
            </span>
          </h3>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {connections
              .filter((c) => (c.zone ?? "—") === zone)
              .map((c) => (
                <Link
                  key={c._id}
                  to={`/app/cabinets/${c._id}`}
                  className="group rounded-xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-1.5 font-medium">
                        {c.kind === "tv" ? (
                          <Tv className="size-4 text-sky-500" />
                        ) : (
                          <Zap className="size-4 text-amber-500" />
                        )}
                        {c.name}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">{c.code}</p>
                    </div>
                    <Badge
                      className={cn(
                        "border-0",
                        c.status === "operational"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : c.status === "maintenance"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                            : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300",
                      )}
                    >
                      {t(c.status)}
                    </Badge>
                  </div>
                  <div className="mt-3 space-y-1 text-xs">
                    {c.parentCode ? (
                      <p className="flex items-center gap-1 text-muted-foreground">
                        <ArrowDownUp className="size-3.5" /> {t("fed from")}{" "}
                        <span className="font-medium text-foreground">
                          {c.parentName} ({c.parentCode})
                        </span>
                      </p>
                    ) : (
                      <p className="flex items-center gap-1 text-muted-foreground">
                        <PlugZap className="size-3.5" /> {t("grid-fed root cabinet")}
                      </p>
                    )}
                    {c.children.length > 0 && (
                      <p className="flex items-center gap-1 text-muted-foreground">
                        <Waypoints className="size-3.5" /> {t("feeds")}{" "}
                        <span className="font-medium text-foreground">
                          {c.children.map((ch) => ch.code).join(", ")}
                        </span>
                      </p>
                    )}
                  </div>
                </Link>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}
