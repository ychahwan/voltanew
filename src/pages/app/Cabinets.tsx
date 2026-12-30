import { useQuery, useMutation } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Link, useLocation, useNavigate } from "react-router";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import { useAuth } from "@/hooks/use-auth";
import { DataTable, type Column } from "@/components/DataTable";
import { DirectoryMetrics } from "@/components/DirectoryMetrics";
import { SearchCombobox } from "@/components/SearchCombobox";
import {
  StatusTaskPrompt,
  type StatusTaskContext,
} from "@/components/StatusTaskPrompt";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CircleCheck,
  CircleOff,
  Eye,
  Globe,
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
import {
  exactTotalForUnfilteredQuery,
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";

import {
  CABINET_KINDS,
  CABINET_STATES,
  type Cabinet,
  type CabinetEditTarget,
  type CabinetOption,
} from "./cabinets/cabinet-types";

export default function Cabinets() {
  const { user } = useAuth();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const { t, lang, dir } = useLanguage();
  const role = user?.role;
  // Same guard as the backend's canManageNetwork.
  const canManageNetwork =
    role === ROLES.TENANT_ADMIN ||
    role === ROLES.PLATFORM_ADMIN ||
    role === ROLES.OFFICE_OPERATOR;
  const [directorySearch, setDirectorySearch] = useState("");
  const [debouncedDirectorySearch, setDebouncedDirectorySearch] = useState("");
  const [tableFilters, setTableFilters] = useState<Record<string, string>>({});
  const [directoryPageSize, setDirectoryPageSize] = useState(25);
  const [directorySort, setDirectorySort] = useState<{
    key: "code" | "name" | "devices";
    direction: "asc" | "desc";
  }>({ key: "code", direction: "asc" });
  const [directoryCursorState, setDirectoryCursorState] =
    useState<CursorPageState>({
      queryKey: "",
      cursors: [null],
      pageIndex: 0,
    });
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedDirectorySearch(directorySearch.trim()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [directorySearch]);
  const handleTableFilters = useCallback((filters: Record<string, string>) => {
    setTableFilters((current) =>
      current.kind === filters.kind && current.status === filters.status
        ? current
        : filters,
    );
  }, []);
  const selectedKind = CABINET_KINDS.find((kind) => kind === tableFilters.kind);
  const selectedStatus = CABINET_STATES.find(
    (status) => status === tableFilters.status,
  );
  const directoryQueryKey = JSON.stringify([
    debouncedDirectorySearch,
    selectedKind ?? "",
    selectedStatus ?? "",
    directorySort.key,
    directorySort.direction,
    directoryPageSize,
  ]);
  const activeDirectoryCursor = getCursorPageState(
    directoryCursorState,
    directoryQueryKey,
  );
  const cabinetPage = useQuery(api.cabinets.directoryPage, {
    ...(debouncedDirectorySearch ? { search: debouncedDirectorySearch } : {}),
    ...(selectedKind ? { kind: selectedKind } : {}),
    ...(selectedStatus ? { status: selectedStatus } : {}),
    sortBy: directorySort.key,
    sortDirection: directorySort.direction,
    paginationOpts: {
      cursor:
        activeDirectoryCursor.cursors[activeDirectoryCursor.pageIndex] ?? null,
      numItems: directoryPageSize,
    },
  });
  const overviewCounts = useQuery(api.overview.summary, {});
  const deviceCounts = useQuery(api.network.directoryCounts, {});
  const internetCounts = useQuery(api.internet.counts, {});
  const total = overviewCounts?.available ? overviewCounts.cabinetCount : null;
  const offline = overviewCounts?.available
    ? overviewCounts.offlineCabinetCount
    : null;
  const operational = overviewCounts?.available
    ? overviewCounts.cabinetCount -
      overviewCounts.offlineCabinetCount -
      overviewCounts.maintenanceCabinetCount
    : null;
  const devices =
    deviceCounts?.switches != null &&
    deviceCounts.tvCables != null &&
    internetCounts?.total != null
      ? deviceCounts.switches +
        deviceCounts.tvCables +
        (internetCounts?.total ?? 0)
      : null;
  const numberFormat = new Intl.NumberFormat(lang);
  const cabinets = cabinetPage?.page ?? [];
  const settings = useQuery(api.settings.get, {});
  const configuredZones = settings?.zones ?? [];
  const createCabinet = useMutation(api.cabinets.create);
  const updateCabinet = useMutation(api.cabinets.update);
  const removeCabinet = useMutation(api.cabinets.remove);

  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<CabinetEditTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Cabinet | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);
  const [parentCabinetSearch, setParentCabinetSearch] = useState("");
  const [form, setForm] = useState({
    kind: "tv" as "tv" | "electricity" | "internet",
    status: "operational" as Cabinet["status"],
    name: "",
    code: "",
    location: "",
    zone: "",
    parentCabinetId: "" as Id<"cabinets"> | "",
    gpsLat: "",
    gpsLng: "",
  });
  const tvCabinetOptions = useQuery(
    api.network.searchCabinetOptions,
    canManageNetwork
      ? {
          q: parentCabinetSearch,
          kind: "tv",
          selectedIds: form.parentCabinetId ? [form.parentCabinetId] : [],
        }
      : "skip",
  );
  const electricityCabinetOptions = useQuery(
    api.network.searchCabinetOptions,
    canManageNetwork
      ? {
          q: parentCabinetSearch,
          kind: "electricity",
          selectedIds: form.parentCabinetId ? [form.parentCabinetId] : [],
        }
      : "skip",
  );
  const internetCabinetOptions = useQuery(
    api.network.searchCabinetOptions,
    canManageNetwork
      ? {
          q: parentCabinetSearch,
          kind: "internet",
          selectedIds: form.parentCabinetId ? [form.parentCabinetId] : [],
        }
      : "skip",
  );
  const parentCabinetOptions: CabinetOption[] =
    (form.kind === "internet"
      ? internetCabinetOptions
      : form.kind === "tv"
        ? tvCabinetOptions
        : electricityCabinetOptions
    )?.filter((cabinet) => !edit || cabinet._id !== edit._id) ?? [];

  const openEdit = useCallback((c: CabinetEditTarget) => {
    setEdit(c);
    setForm({
      kind: c.kind,
      status: c.status,
      name: c.name,
      code: c.code,
      location: c.location,
      zone: c.zone ?? "",
      parentCabinetId: c.parentCabinetId ?? "",
      gpsLat: c.gpsLat?.toString() ?? "",
      gpsLng: c.gpsLng?.toString() ?? "",
    });
    setOpen(true);
  }, []);

  const editCabinetId =
    state && typeof state.editCabinetId === "string"
      ? state.editCabinetId
      : null;
  const requestedCabinet = useQuery(
    api.cabinets.detailHeader,
    canManageNetwork && editCabinetId ? { id: editCabinetId } : "skip",
  );
  useEffect(() => {
    if (!canManageNetwork || !editCabinetId || requestedCabinet === undefined)
      return;
    const timer = window.setTimeout(() => {
      if (requestedCabinet) openEdit(requestedCabinet.cabinet);
      else toast.error(t("Cabinet not found."));
      void navigate({ pathname, search }, { replace: true, state: null });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    canManageNetwork,
    editCabinetId,
    requestedCabinet,
    openEdit,
    navigate,
    pathname,
    search,
    t,
  ]);

  const submit = async () => {
    try {
      if (edit) {
        await updateCabinet({
          id: edit._id,
          name: form.name,
          location: form.location,
          zone: form.zone,
          status: form.status,
          // Empty selection = explicitly clear the upstream link (grid-fed).
          parentCabinetId: form.parentCabinetId || null,
          gpsLat: form.gpsLat ? Number(form.gpsLat) : undefined,
          gpsLng: form.gpsLng ? Number(form.gpsLng) : undefined,
        });
        toast.success(t("Cabinet updated"));
        if (form.status !== edit.status && user?.tenantId) {
          setTaskCtx({
            entityLabel: `${edit.name} (${edit.code})`,
            status: form.status,
            zone: form.zone || undefined,
            tenantId: user.tenantId,
          });
        }
      } else {
        await createCabinet({
          kind: form.kind,
          name: form.name,
          code: form.code,
          location: form.location,
          zone: form.zone || undefined,
          parentCabinetId: form.parentCabinetId || undefined,
          gpsLat: form.gpsLat ? Number(form.gpsLat) : undefined,
          gpsLng: form.gpsLng ? Number(form.gpsLng) : undefined,
        });
        toast.success(t("Cabinet created"));
      }
      setOpen(false);
      setEdit(null);
      setForm({
        kind: "tv",
        status: "operational",
        name: "",
        code: "",
        location: "",
        zone: "",
        parentCabinetId: "",
        gpsLat: "",
        gpsLng: "",
      });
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
      await updateCabinet({ id: c._id, status: next });
      toast.success(t("Status → {status}", { status: t(next) }));
      if (user?.tenantId) {
        setTaskCtx({
          entityLabel: `${c.name} (${c.code})`,
          status: next,
          zone: c.zone,
          tenantId: user.tenantId,
        });
      }
    } catch (e) {
      toast.error(friendlyError(e, t("Update failed")));
    }
  };

  const deleteCabinet = async () => {
    if (!deleteTarget) return;
    setDeletePending(true);
    try {
      await removeCabinet({ id: deleteTarget._id });
      toast.success(t("Cabinet removed"));
      setDeleteTarget(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setDeletePending(false);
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
      sortable: false,
      header: t("Kind"),
      value: (c) => c.kind,
      render: (c) => (
        <Badge
          variant="outline"
          className={`gap-1 ${
            c.kind === "tv"
              ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300"
              : c.kind === "internet"
                ? "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-300"
                : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
          }`}
        >
          {c.kind === "tv" ? (
            <Tv className="size-3" />
          ) : c.kind === "internet" ? (
            <Globe className="size-3" />
          ) : (
            <Zap className="size-3" />
          )}
          {c.kind === "internet"
            ? t("Internet")
            : c.kind === "tv"
              ? t("TV")
              : t("Electricity")}
        </Badge>
      ),
    },
    {
      key: "location",
      sortable: false,
      header: t("Location"),
      value: (c) => c.location,
      render: (c) =>
        c.location ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />{" "}
            {c.location}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "deviceCount",
      header: t("Devices"),
      value: (c) => c.deviceCount ?? -1,
      render: (c) => {
        const n = c.deviceCount;
        return (
          <span
            className="inline-flex items-center gap-1.5 text-muted-foreground"
            title={
              c.deviceCountAvailable
                ? t(
                    c.kind === "internet"
                      ? "Internet cables: {n}"
                      : c.kind === "tv"
                        ? "TV cables: {n}"
                        : "Switches: {n}",
                    {
                      n: n ?? 0,
                    },
                  )
                : t("Device count unavailable")
            }
          >
            {c.kind === "tv" ? (
              <Tv className="size-3.5" />
            ) : c.kind === "internet" ? (
              <Globe className="size-3.5" />
            ) : (
              <Zap className="size-3.5" />
            )}
            {!c.deviceCountAvailable
              ? "—"
              : `${n ?? 0}${c.deviceCountExact ? "" : "+"}`}
          </span>
        );
      },
    },
    {
      key: "status",
      sortable: false,
      header: t("Status"),
      value: (c) => c.status,
      render: (c) =>
        canManageNetwork ? (
          <button
            onClick={() => cycleStatus(c)}
            title={t("Click to change status")}
            className="cursor-pointer"
          >
            <Badge className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}>
              {t(c.status)}
            </Badge>
          </button>
        ) : (
          <Badge className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}>
            {t(c.status)}
          </Badge>
        ),
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      align: "right",
      render: (c) => (
        <div className="flex justify-end gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground"
              >
                <Link
                  to={`/app/cabinets/${c._id}`}
                  aria-label={t("View cabinet")}
                >
                  <Eye className="size-4" />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("View cabinet")}</TooltipContent>
          </Tooltip>
          {canManageNetwork && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-primary hover:text-primary/80"
                    onClick={() => openEdit(c)}
                    aria-label={t("Edit cabinet")}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("Edit cabinet")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-destructive hover:text-destructive"
                    onClick={() => setDeleteTarget(c)}
                    aria-label={t("Delete cabinet")}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("Delete cabinet")}</TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground sm:grid">
            <Boxes className="size-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
              {t("Cabinets")}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t(
                "TV and electricity distribution cabinets — click a code for the full detail view.",
              )}
            </p>
          </div>
        </div>
        <Dialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (!o) {
              setEdit(null);
              setParentCabinetSearch("");
            }
          }}
        >
          {canManageNetwork && (
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" /> {t("New cabinet")}
              </Button>
            </DialogTrigger>
          )}
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {edit ? t("Edit cabinet") : t("New cabinet")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("Kind")}</Label>
                  <Select
                    value={form.kind}
                    disabled={!!edit}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        kind: v as "tv" | "electricity" | "internet",
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="internet">{t("Internet")}</SelectItem>
                      <SelectItem value="tv">{t("TV")}</SelectItem>
                      <SelectItem value="electricity">
                        {t("Electricity")}
                      </SelectItem>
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
                    placeholder="CAB-001"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                {" "}
                <Label>{t("Name")}</Label>
                <Input
                  maxLength={LIMITS.name}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={t("Main cabinet")}
                />
              </div>
              <div className="space-y-1.5">
                {" "}
                <Label>{t("Location")}</Label>
                <Input
                  maxLength={LIMITS.address}
                  value={form.location}
                  onChange={(e) =>
                    setForm({ ...form, location: e.target.value })
                  }
                  placeholder={t("Main street, bldg 12")}
                />
              </div>
              <div className="space-y-1.5">
                {" "}
                <Label>{t("Zone")}</Label>
                {configuredZones.length > 0 ? (
                  <Select
                    value={form.zone || "__none__"}
                    onValueChange={(v) =>
                      setForm({ ...form, zone: v === "__none__" ? "" : v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("No zone")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t("No zone")}</SelectItem>
                      {configuredZones.map((z) => (
                        <SelectItem key={z} value={z}>
                          {z}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                    {t(
                      "No zones configured — define them in Settings → Zones.",
                    )}
                  </p>
                )}
              </div>
              {edit && (
                <div className="space-y-1.5">
                  <Label>{t("Status")}</Label>
                  <Select
                    value={form.status}
                    onValueChange={(value) => {
                      const status = CABINET_STATES.find(
                        (candidate) => candidate === value,
                      );
                      if (status) {
                        setForm((current) => ({ ...current, status }));
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CABINET_STATES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {t(status)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>
                  {t("Connected from")}{" "}
                  <span className="font-normal text-muted-foreground">
                    ({t("optional")})
                  </span>
                </Label>
                <SearchCombobox
                  value={form.parentCabinetId}
                  onValueChange={(value) => {
                    if (!value) {
                      setForm({ ...form, parentCabinetId: "" });
                      return;
                    }
                    const selected = parentCabinetOptions.find(
                      (cabinet) => cabinet._id === value,
                    );
                    if (selected)
                      setForm({ ...form, parentCabinetId: selected._id });
                  }}
                  clearable
                  options={parentCabinetOptions.map((cabinet) => ({
                    value: cabinet._id,
                    label: `${cabinet.name} (${cabinet.code})`,
                    hint: cabinet.zone,
                  }))}
                  placeholder={t("None — fed directly from the grid")}
                  searchPlaceholder={t("Search cabinet code…")}
                  searchValue={parentCabinetSearch}
                  onSearchValueChange={setParentCabinetSearch}
                />
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Leave empty for a grid-fed root cabinet. Pick the cabinet that feeds this one to build the distribution tree.",
                  )}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>{t("GPS latitude")}</Label>
                  <Input
                    maxLength={LIMITS.gps}
                    value={form.gpsLat}
                    onChange={(e) =>
                      setForm({ ...form, gpsLat: e.target.value })
                    }
                    placeholder="33.8938"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>{t("GPS longitude")}</Label>
                  <Input
                    maxLength={LIMITS.gps}
                    value={form.gpsLng}
                    onChange={(e) =>
                      setForm({ ...form, gpsLng: e.target.value })
                    }
                    placeholder="35.5018"
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                onClick={submit}
                disabled={
                  !form.name.trim() ||
                  (!edit && (!form.code.trim() || !form.location.trim()))
                }
              >
                {edit ? t("Save changes") : t("Create cabinet")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <DirectoryMetrics
        locale={lang}
        total={total}
        metrics={[
          {
            label: t("Total cabinets"),
            count: total,
            icon: Boxes,
            tone: "bg-primary/10 text-primary",
          },
          {
            label: t("operational"),
            count: operational,
            icon: CircleCheck,
            tone: CABINET_STATUS_STYLE.operational,
            share: true,
          },
          {
            label: t("offline"),
            count: offline,
            icon: CircleOff,
            tone: CABINET_STATUS_STYLE.offline,
            share: true,
          },
          {
            label: t("Connected devices"),
            count: devices,
            icon: PlugZap,
            tone: "bg-primary/10 text-primary",
          },
        ]}
      />

      <Tabs defaultValue="list" dir={dir} className="gap-1">
        <TabsList className="h-auto max-w-full justify-start overflow-x-auto rounded-none bg-transparent p-0 [&_[data-slot=tabs-trigger]]:h-10 [&_[data-slot=tabs-trigger]]:rounded-none [&_[data-state=active]]:border-b-primary [&_[data-state=active]]:bg-transparent [&_[data-state=active]]:text-primary [&_[data-state=active]]:shadow-none dark:[&_[data-state=active]]:bg-transparent dark:[&_[data-state=active]]:text-primary">
          <TabsTrigger value="list" className="gap-1.5">
            <Boxes className="size-4" /> {t("All cabinets")}
            {total != null && (
              <Badge variant="secondary" className="tabular-nums">
                {numberFormat.format(total)}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="connections" className="gap-1.5">
            <Waypoints className="size-4" /> {t("Connections")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list">
          <div className="min-w-0 rounded-xl border bg-card p-3 shadow-sm sm:p-4">
            <p className="mb-3 text-xs text-muted-foreground">
              {t(
                "Search, kind, and status filters apply across all cabinets before pagination.",
              )}
            </p>
            <DataTable
              columns={columns}
              rows={cabinets}
              rowKey={(c) => c._id}
              pageSize={25}
              pageSizeChoices={[25, 50, 100]}
              maxPageSize={100}
              totalRecordCount={exactTotalForUnfilteredQuery(
                overviewCounts?.cabinetCount,
                overviewCounts?.available,
                Boolean(
                  directorySearch.trim() || selectedKind || selectedStatus,
                ),
              )}
              isLoading={cabinetPage === undefined}
              cursorNavigation={{
                pageNumber: activeDirectoryCursor.pageIndex + 1,
                canPrevious: activeDirectoryCursor.pageIndex > 0,
                canNext: Boolean(cabinetPage && !cabinetPage.isDone),
                onPrevious: () =>
                  setDirectoryCursorState((state) =>
                    getPreviousCursorPageState(state, directoryQueryKey),
                  ),
                onNext: () => {
                  if (!cabinetPage || cabinetPage.isDone) return;
                  setDirectoryCursorState((state) =>
                    getNextCursorPageState(
                      state,
                      directoryQueryKey,
                      cabinetPage.continueCursor,
                    ),
                  );
                },
                onPageSizeChange: setDirectoryPageSize,
              }}
              serverSearch={Boolean(directorySearch.trim())}
              serverFilters
              serverSort
              onServerSortChange={(key, direction) => {
                if (!key) {
                  setDirectorySort({ key: "code", direction: "asc" });
                } else if (
                  key === "code" ||
                  key === "name" ||
                  key === "deviceCount"
                ) {
                  const sortKey = key === "deviceCount" ? "devices" : key;
                  setDirectorySort({ key: sortKey, direction });
                }
              }}
              onSearchChange={setDirectorySearch}
              onFilteredChange={handleTableFilters}
              searchPlaceholder={t("Search cabinet code or name…")}
              filters={[
                {
                  key: "kind",
                  label: t("Kind"),
                  options: CABINET_KINDS.map((kind) => ({
                    value: kind,
                    label:
                      kind === "internet"
                        ? t("Internet")
                        : t(kind === "tv" ? "TV" : "Electricity"),
                  })),
                  match: (c, v) => c.kind === v,
                },
                {
                  key: "status",
                  label: t("Status"),
                  options: CABINET_STATES.map((s) => ({
                    value: s,
                    label: t(s),
                  })),
                  match: (c, v) => c.status === v,
                },
              ]}
              emptyState={
                <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                  <Boxes className="size-6" />
                  {t(
                    "No cabinets yet. Create your first TV or electricity cabinet.",
                  )}
                </span>
              }
            />
          </div>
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

      {/* Deleting a cabinet is destructive: confirm first. */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => {
          if (!o) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Delete cabinet?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This permanently removes {name} ({code}) from the directory. Cabinets with linked clients, cables, or switches cannot be deleted. This action cannot be undone.",
                {
                  name: deleteTarget?.name ?? "",
                  code: deleteTarget?.code ?? "",
                },
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletePending}
              onClick={() => void deleteCabinet()}
              data-testid="delete-cabinet-confirm"
            >
              {t("Delete cabinet")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

import { CabinetConnections } from "./cabinets/cabinet-connections";
