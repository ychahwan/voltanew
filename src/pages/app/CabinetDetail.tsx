import { usePaginatedQuery, useQuery, useMutation } from "convex/react";
import { useAuthToken } from "@convex-dev/auth/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useParams, Link } from "react-router";
import { useState, useMemo, useRef, useEffect } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import {
  ArrowLeft,
  BadgePercent,
  Cable,
  Camera,
  Gauge,
  GitFork,
  History,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Radio,
  Search,
  StickyNote,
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
import { DataTable, type Column } from "@/components/DataTable";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { SearchCombobox } from "@/components/SearchCombobox";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import {
  StatusTaskPrompt,
  type StatusTaskContext,
} from "@/components/StatusTaskPrompt";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MONTH_NAMES, fmtMoney, parseMoneyToCents } from "@/lib/format";
import { switchTypeLabels } from "@/lib/switch-types";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";
import { uploadAuthenticatedFile } from "@/lib/storage-upload";
import { InternalNotesPanel } from "@/components/InternalNotesPanel";

type SwitchRow = FunctionReturnType<
  typeof api.cabinets.switchesPage
>["page"][number];
type CableRow = FunctionReturnType<
  typeof api.cabinets.cablesPage
>["page"][number];
type UploadRow = FunctionReturnType<
  typeof api.cabinets.uploadsPage
>["page"][number];
type PricingMode = "official" | "fixed" | "percent";
const isPricingMode = (value: string): value is PricingMode =>
  value === "official" || value === "fixed" || value === "percent";
type MappingItem = FunctionReturnType<
  typeof api.network.mappingCandidates
>[number];
type ClientId = Id<"clients">;

function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  const style: Record<string, string> = {
    operational:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    maintenance:
      "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    offline: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
    active:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    suspended:
      "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    archived: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
    pending:
      "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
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
  const accessToken = useAuthToken();
  const { t } = useLanguage();
  const { id } = useParams();
  const { user } = useAuth();
  const canManageNetwork =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const canClearHistory =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const [tabSelection, setTabSelection] = useState<{ cabinetId: string; value: string } | null>(null);
  const data = useQuery(api.cabinets.detailHeader, { id: id ?? "" });
  const currentCabinetId = data?.cabinet._id;
  const defaultTab = data?.cabinet.kind === "tv" ? "cables" : "switches";
  const activeTab = currentCabinetId && tabSelection?.cabinetId === currentCabinetId
    ? tabSelection.value
    : defaultTab;
  const canViewCabinetNotes =
    user?.role === ROLES.FIELD_OPERATOR || user?.role === ROLES.OFFICE_OPERATOR ||
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const notePages = usePaginatedQuery(
    api.notes.cabinetPage,
    activeTab === "notes" && canViewCabinetNotes && currentCabinetId
      ? { cabinetId: currentCabinetId }
      : "skip",
    { initialNumItems: 25 },
  );
  const switchPages = usePaginatedQuery(
    api.cabinets.switchesPage,
    currentCabinetId && data?.cabinet.kind === "electricity"
      ? { cabinetId: currentCabinetId }
      : "skip",
    { initialNumItems: 50 },
  );
  const cablePages = usePaginatedQuery(
    api.cabinets.cablesPage,
    currentCabinetId && data?.cabinet.kind === "tv"
      ? { cabinetId: currentCabinetId }
      : "skip",
    { initialNumItems: 50 },
  );
  const uploadPages = usePaginatedQuery(
    api.cabinets.uploadsPage,
    currentCabinetId && data?.cabinet.kind === "electricity"
      ? { cabinetId: currentCabinetId }
      : "skip",
    { initialNumItems: 20 },
  );
  const switchRows = switchPages.results;
  const cableRows = cablePages.results;
  const uploadRows = uploadPages.results;
  const cabinetPages = usePaginatedQuery(
    api.cabinets.topologyPage,
    activeTab === "connected" ? {} : "skip",
    { initialNumItems: 50 },
  );
  const topologyStatsPages = usePaginatedQuery(
    api.cabinets.topologyStatsPage,
    activeTab === "connected" ? {} : "skip",
    { initialNumItems: 8 },
  );
  const suspendedSwitchPages = usePaginatedQuery(
    api.network.suspendedSwitchPage,
    {},
    { initialNumItems: 50 },
  );
  const allCabinets = cabinetPages.results;
  const cabinetPageStatus = cabinetPages.status;
  const loadMoreCabinetPages = cabinetPages.loadMore;
  const topologyStatsStatus = topologyStatsPages.status;
  const topologyStatsCount = topologyStatsPages.results.length;
  const loadMoreTopologyStats = topologyStatsPages.loadMore;
  const topologyStatsById = useMemo(
    () => new Map(topologyStatsPages.results.map((summary) => [summary.cabinetId, summary])),
    [topologyStatsPages.results],
  );
  useEffect(() => {
    if (activeTab !== "connected" || !currentCabinetId) return;
    if (
      !allCabinets.some((cabinet) => cabinet._id === currentCabinetId) &&
      cabinetPageStatus === "CanLoadMore"
    ) {
      loadMoreCabinetPages(50);
    }
  }, [activeTab, allCabinets, cabinetPageStatus, currentCabinetId, loadMoreCabinetPages]);
  useEffect(() => {
    if (
      activeTab === "connected" &&
      topologyStatsStatus === "CanLoadMore" &&
      (topologyStatsCount < allCabinets.length || cabinetPageStatus === "Exhausted")
    ) {
      loadMoreTopologyStats(8);
    }
  }, [activeTab, allCabinets.length, cabinetPageStatus, loadMoreTopologyStats, topologyStatsCount, topologyStatsStatus]);
  const suspendedSwitchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const networkSwitch of suspendedSwitchPages.results) {
      counts.set(
        networkSwitch.cabinetId,
        (counts.get(networkSwitch.cabinetId) ?? 0) + 1,
      );
    }
    return counts;
  }, [suspendedSwitchPages.results]);
  const treeCabinets = useMemo(
    () =>
      allCabinets.map((cabinet) => ({
        ...cabinet,
        amperage: topologyStatsById.get(cabinet._id)?.amperage,
        switchCount: topologyStatsById.get(cabinet._id)?.switchCount,
        customerCount: topologyStatsById.get(cabinet._id)?.customerCount,
        alertSwitches: suspendedSwitchCounts.get(cabinet._id) ?? 0,
      })),
    [allCabinets, suspendedSwitchCounts, topologyStatsById],
  );
  const createCable = useMutation(api.network.createTvCable);
  const createSwitchMut = useMutation(api.network.createSwitch);
  const updateCable = useMutation(api.network.updateTvCable);
  const updateSwitchMut = useMutation(api.network.updateSwitch);
  const setPhoto = useMutation(api.cabinets.setPhoto);
  const clearPhotoMut = useMutation(api.cabinets.clearPhoto);
  const generateUploadUrl = useMutation(api.aiReading.generateUploadUrl);
  const abandonUpload = useMutation(api.storageUploads.abandon);
  const addCabinetNote = useMutation(api.notes.addCabinet);
  const updateCabinetNote = useMutation(api.notes.updateCabinet);
  const deleteCabinetNote = useMutation(api.notes.deleteCabinet);
  const [notesSaving, setNotesSaving] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [pendingAssetActions, setPendingAssetActions] = useState<Set<string>>(
    new Set(),
  );
  const pendingAssetActionIds = useRef(new Set<string>());

  const saveCabinetNote = async (body: string) => {
    if (!currentCabinetId || notesSaving) return false;
    setNotesSaving(true);
    try {
      await addCabinetNote({ cabinetId: currentCabinetId, body });
      toast.success(t("Note added"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, t("Could not save note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };
  const editCabinetNote = async (noteId: Id<"internalNotes">, body: string) => {
    if (!currentCabinetId || notesSaving) return false;
    setNotesSaving(true);
    try {
      await updateCabinetNote({ cabinetId: currentCabinetId, noteId, body });
      toast.success(t("Note updated"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, t("Could not save note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };
  const removeCabinetNote = async (noteId: Id<"internalNotes">) => {
    if (!currentCabinetId || notesSaving) return false;
    setNotesSaving(true);
    try {
      await deleteCabinetNote({ cabinetId: currentCabinetId, noteId });
      toast.success(t("Note deleted"));
      return true;
    } catch (error) {
      toast.error(friendlyError(error, t("Could not delete note")));
      return false;
    } finally {
      setNotesSaving(false);
    }
  };

  const onPhotoPicked = async (file: File) => {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(
        file.type.toLowerCase(),
      )
    ) {
      toast.error(t("Only JPEG, PNG, and WebP images are allowed"));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error(t("Image must be 15 MB or smaller"));
      return;
    }
    setPhotoBusy(true);
    let orphanedUpload:
      | { intentId: Id<"uploadIntents">; storageId?: string }
      | undefined;
    try {
      // Browser → Convex storage directly, then attach the storage id.
      const { intentId } = await generateUploadUrl({
        kind: "cabinetPhoto",
      });
      orphanedUpload = { intentId };
      const { storageId } = await uploadAuthenticatedFile(file, intentId, accessToken);
      orphanedUpload.storageId = storageId;
      const cabinetId = data?.cabinet._id;
      if (!cabinetId) throw new Error(t("Cabinet not found."));
      await setPhoto({ id: cabinetId, storageId, uploadIntentId: intentId });
      toast.success(t("Photo updated"));
    } catch (e) {
      if (orphanedUpload) {
        try {
          await abandonUpload(orphanedUpload);
        } catch {
          // Preserve the original upload/attach error; pending intents expire.
        }
      }
      toast.error(friendlyError(e, t("Failed to upload photo")));
    } finally {
      setPhotoBusy(false);
    }
  };

  const onPhotoRemoved = async () => {
    setPhotoBusy(true);
    try {
      const cabinetId = data?.cabinet._id;
      if (!cabinetId) throw new Error(t("Cabinet not found."));
      await clearPhotoMut({ id: cabinetId });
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

  // New-cable form
  const [ncClientId, setNcClientId] = useState<ClientId | "">("");
  const [ncCode, setNcCode] = useState("");
  const [ncPrice, setNcPrice] = useState("");
  const [ncMode, setNcMode] = useState<PricingMode>("official");
  const [ncPercent, setNcPercent] = useState("");
  // New-switch form
  const [nsClientId, setNsClientId] = useState<ClientId | "">("");
  const [nsCode, setNsCode] = useState("");
  const [nsCableCode, setNsCableCode] = useState("");
  const [nsType, setNsType] = useState("");
  const [nsMode, setNsMode] = useState<"fixed" | "consumption">("fixed");
  const [nsPrice, setNsPrice] = useState("");
  const [nsPriceMode, setNsPriceMode] = useState<PricingMode>("official");
  const [nsPercent, setNsPercent] = useState("");
  const [busy, setBusy] = useState(false);
  const [mapSearch, setMapSearch] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [mappingId, setMappingId] = useState<
    Id<"tvCables"> | Id<"switches"> | null
  >(null);
  const [switchToRemove, setSwitchToRemove] = useState<SwitchRow | null>(null);
  const [switchHistoryToClear, setSwitchHistoryToClear] =
    useState<SwitchRow | null>(null);
  const [assetActionPending, setAssetActionPending] = useState(false);

  const settings = useQuery(api.settings.get, {});
  const currency = settings?.currency ?? "USD";
  const selectedClientIds = [ncClientId, nsClientId].filter(
    (clientId): clientId is ClientId => clientId !== "",
  );
  const clients = useQuery(
    api.network.searchClientOptions,
    canManageNetwork
      ? { q: clientSearch, selectedIds: selectedClientIds }
      : "skip",
  );
  const selectClient = (value: string): ClientId | "" =>
    clients?.find((client) => client._id === value)?._id ?? "";

  const resetCableForm = () => {
    setNcClientId("");
    setClientSearch("");
    setNcCode("");
    setNcPrice("");
    setNcMode("official");
    setNcPercent("");
  };
  const resetSwitchForm = () => {
    setNsClientId("");
    setClientSearch("");
    setNsCode("");
    setNsCableCode("");
    setNsType("");
    setNsMode("fixed");
    setNsPrice("");
    setNsPriceMode("official");
    setNsPercent("");
  };

  // Type options from the tenant's catalog (Settings → Electricity), plus any
  // label still present on this cabinet's switches so old rows stay editable
  // (same rule as the Network page's editor).
  const configuredSwitchTypeOptions = useMemo(
    () => switchTypeLabels(settings?.switchTypes ?? []),
    [settings?.switchTypes],
  );
  // Default the new-switch type to the first valid catalog option (never a
  // hardcoded ampere that the tenant may not have configured).
  const defaultNsType = configuredSwitchTypeOptions[0] ?? "";
  const selectedNsType = configuredSwitchTypeOptions.includes(nsType)
    ? nsType
    : defaultNsType;

  // Items attached to OTHER cabinets, for the map-into-this-cabinet dialog.
  // Must live above the early returns: hooks can never run conditionally.
  const removeSwitch = useMutation(api.network.removeSwitch);
  const clearSwitchHistory = useMutation(api.network.clearSwitchHistory);
  // After a status change, offer the follow-up task (same flow as Network).
  const [taskCtx, setTaskCtx] = useState<StatusTaskContext | null>(null);
  const cabId = data?.cabinet?._id;
  const mapItems = useQuery(
    api.network.mappingCandidates,
    mapKind && cabId
      ? { kind: mapKind, cabinetId: cabId, search: mapSearch }
      : "skip",
  );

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
        <p className="text-sm text-muted-foreground">
          {t("Cabinet not found.")}
        </p>
        <Button asChild variant="outline">
          <Link to="/app/cabinets">
            <ArrowLeft className="mr-2 size-4" /> {t("Back to cabinets")}
          </Link>
        </Button>
      </div>
    );
  }

  const cab = data.cabinet;
  const loadedAssets = cab.kind === "tv" ? cableRows : switchRows;
  const loadedClientCount = new Set(loadedAssets.map((asset) => asset.clientId))
    .size;

  const clientOptions = (clients ?? []).map((cl) => ({
    value: cl._id,
    label: `${cl.name} ${cl.family ?? ""}`.trim(),
    hint: cl.code,
  }));

  const submitNewCable = async () => {
    const client = clients?.find((item) => item._id === ncClientId);
    if (!client || !ncCode.trim()) {
      toast.error(t("Client and cable code are required"));
      return;
    }
    // Pricing validation: reject empty/invalid/negative numbers up front so
    // we never send NaN or a negative price to the backend.
    let price: number | undefined;
    if (ncPrice.trim() !== "") {
      try {
        price = parseMoneyToCents(ncPrice);
      } catch {
        toast.error(t("Enter a valid price with up to two decimal places"));
        return;
      }
      if (!Number.isSafeInteger(price) || price < 0) {
        toast.error(t("Price must be a non-negative number"));
        return;
      }
    }
    if (ncMode === "fixed" && price === undefined) {
      toast.error(t("A fixed price is required"));
      return;
    }
    let percentOf: number | undefined;
    if (ncMode === "percent") {
      percentOf = Number(ncPercent);
      if (
        ncPercent.trim() === "" ||
        !Number.isInteger(percentOf) ||
        percentOf <= 0 ||
        percentOf > 1000
      ) {
        toast.error(t("Percent must be a whole number between 1 and 1000"));
        return;
      }
    }
    setBusy(true);
    try {
      await createCable({
        clientId: client._id,
        cabinetId: cab._id,
        code: ncCode,
        price: ncMode === "fixed" ? price : undefined,
        priceMode: ncMode,
        percentOf: ncMode === "percent" ? percentOf : undefined,
      });
      toast.success(t("Cable {code} added", { code: ncCode.toUpperCase() }));
      setAddCableOpen(false);
      // Reset ALL form fields (pricing mode and percent included) so the
      // dialog opens clean next time.
      resetCableForm();
    } catch (e) {
      toast.error(friendlyError(e, t("Could not add cable")));
    } finally {
      setBusy(false);
    }
  };

  const submitNewSwitch = async () => {
    const client = clients?.find((item) => item._id === nsClientId);
    if (!client || !nsCode.trim() || !nsCableCode.trim()) {
      toast.error(t("Client, switch code and cable code are required"));
      return;
    }
    if (!settings) {
      toast.error(t("Switch type settings are still loading"));
      return;
    }
    if (!selectedNsType) {
      toast.error(
        configuredSwitchTypeOptions.length
          ? t("Switch type is required")
          : t("Configure switch types in Settings → Electricity first"),
      );
      return;
    }
    // Pricing validation: reject empty/invalid/negative numbers up front so
    // we never send NaN or a negative price to the backend.
    let price: number | undefined;
    if (nsPrice.trim() !== "") {
      try {
        price = parseMoneyToCents(nsPrice);
      } catch {
        toast.error(t("Enter a valid price with up to two decimal places"));
        return;
      }
      if (!Number.isSafeInteger(price) || price < 0) {
        toast.error(t("Price must be a non-negative number"));
        return;
      }
    }
    if (nsPriceMode === "fixed" && price === undefined) {
      toast.error(t("A fixed price is required"));
      return;
    }
    let percentOf: number | undefined;
    if (nsPriceMode === "percent") {
      percentOf = Number(nsPercent);
      if (
        nsPercent.trim() === "" ||
        !Number.isInteger(percentOf) ||
        percentOf <= 0 ||
        percentOf > 1000
      ) {
        toast.error(t("Percent must be a whole number between 1 and 1000"));
        return;
      }
    }
    setBusy(true);
    try {
      await createSwitchMut({
        clientId: client._id,
        cabinetId: cab._id,
        code: nsCode,
        cableCode: nsCableCode,
        type: selectedNsType,
        billingMode: nsMode,
        price: nsPriceMode === "fixed" ? price : undefined,
        priceMode: nsPriceMode,
        percentOf: nsPriceMode === "percent" ? percentOf : undefined,
      });
      toast.success(t("Switch {code} added", { code: nsCode.toUpperCase() }));
      setAddSwitchOpen(false);
      // Reset ALL form fields (pricing mode and percent included) so the
      // dialog opens clean next time.
      resetSwitchForm();
    } catch (e) {
      toast.error(friendlyError(e, t("Could not add switch")));
    } finally {
      setBusy(false);
    }
  };

  const mapExisting = async (item: MappingItem) => {
    // Guard against double-submission while a mapping mutation is still
    // running (the dialog list stays mounted).
    if (mappingId !== null) return;
    setMappingId(item.id);
    try {
      if (item.kind === "cable") {
        await updateCable({
          id: item.id,
          cabinetId: cab._id,
          expectedCabinetId: item.currentCabinetId,
        });
      } else {
        await updateSwitchMut({
          id: item.id,
          cabinetId: cab._id,
          expectedCabinetId: item.currentCabinetId,
        });
      }
      toast.success(t("Attached to this cabinet"));
      setMapKind(null);
    } catch (e) {
      toast.error(friendlyError(e, t("Mapping failed")));
    } finally {
      setMappingId(null);
    }
  };

  const performAssetAction = async (
    id: string,
    action: () => Promise<void>,
  ) => {
    if (pendingAssetActionIds.current.has(id)) return;
    pendingAssetActionIds.current.add(id);
    setPendingAssetActions(new Set(pendingAssetActionIds.current));
    try {
      await action();
    } finally {
      pendingAssetActionIds.current.delete(id);
      setPendingAssetActions(new Set(pendingAssetActionIds.current));
    }
  };

  const switchCols: Column<SwitchRow>[] = [
    {
      key: "code",
      header: t("Switch"),
      value: (s) => s.code,
      render: (s) => (
        <Link
          to={`/app/network/switches/${s._id}`}
          className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          title={t("View switch details")}
        >
          <Zap className="size-3.5" /> {s.code}
        </Link>
      ),
    },
    {
      key: "type",
      header: t("Type"),
      value: (s) => s.type,
      render: (s) => (
        <Badge className="border-0 bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
          {s.type}
        </Badge>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (s) => s.clientName,
      render: (s) =>
        s.clientId ? (
          <Link
            className="text-primary hover:underline"
            to={`/app/clients/${s.clientId}`}
          >
            {s.clientName}
          </Link>
        ) : (
          <span>{s.clientName}</span>
        ),
    },
    {
      key: "billing",
      header: t("Billing"),
      value: (s) => s.billingMode,
      render: (s) =>
        s.billingMode === "consumption" ? t("Per kWh") : t("Fixed"),
    },
    {
      key: "cable",
      header: t("Cable code"),
      value: (s) => s.cableCode,
      render: (s) => <span className="font-mono text-xs">{s.cableCode}</span>,
    },
    {
      key: "latest",
      header: t("Latest reading"),
      value: (s) => (s.latestReading ? s.latestReading.currValue : -1),
      render: (s) =>
        s.latestReading ? (
          <span className="flex items-center justify-end gap-2">
            <span>{s.latestReading.currValue.toLocaleString()}</span>
            <span className="text-xs text-muted-foreground">
              ({MONTH_NAMES[s.latestReading.month - 1].slice(0, 3)}{" "}
              {s.latestReading.year} · {s.latestReading.kwh} kWh)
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
    {
      key: "status",
      header: t("Status"),
      value: (s) => `${s.status}${s.waived ? " (waived)" : ""}`,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status={s.status} />
          {s.waived && (
            <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
              <BadgePercent className="size-3" /> {t("waived")}
            </Badge>
          )}
        </span>
      ),
    },
    ...(canManageNetwork
      ? [
          {
            key: "actions",
            header: t("Actions"),
            sortable: false,
            align: "right" as const,
            render: (s: SwitchRow) => (
              <div className="flex items-center justify-end gap-0.5">
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-primary hover:text-primary/80"
                  title={t("Edit switch")}
                  aria-label={t("Edit switch {code}", { code: s.code })}
                >
                  <Link to={`/app/network/switches/${s._id}`}><Pencil className="size-3.5" /></Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className={
                    s.waived
                      ? "size-8 p-0 text-violet-600 dark:text-violet-300"
                      : "size-8 p-0 text-muted-foreground hover:text-foreground"
                  }
                  disabled={pendingAssetActions.has(s._id) || s.clientStatus === "archived"}
                  onClick={() =>
                    void performAssetAction(s._id, async () => {
                      try {
                        await updateSwitchMut({ id: s._id, waived: !s.waived });
                        toast.success(
                          !s.waived
                            ? t("{code} waived — excluded from billing", {
                                code: s.code,
                              })
                            : t("{code} back on normal billing", {
                                code: s.code,
                              }),
                        );
                      } catch (e) {
                        toast.error(friendlyError(e, t("Update failed")));
                      }
                    })
                  }
                  title={
                    s.waived
                      ? t("Remove waiver (resume billing)")
                      : t("Waive from billing")
                  }
                  aria-label={
                    s.waived
                      ? t("Remove waiver from switch {code}", { code: s.code })
                      : t("Waive switch {code} from billing", { code: s.code })
                  }
                >
                  <BadgePercent className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-muted-foreground hover:text-foreground"
                  disabled={
                    s.status === "archived" || pendingAssetActions.has(s._id)
                  }
                  onClick={() =>
                    void performAssetAction(s._id, async () => {
                      // Archived switches are out of service for good; don't
                      // offer the enable/disable toggle (valid transitions
                      // only: active ↔ suspended).
                      if (s.status !== "active" && s.status !== "suspended")
                        return;
                      const next =
                        s.status === "active" ? "suspended" : "active";
                      try {
                        await updateSwitchMut({ id: s._id, status: next });
                        toast.success(
                          t("{code} {state}", {
                            code: s.code,
                            state:
                              next === "active" ? t("enabled") : t("disabled"),
                          }),
                        );
                        setTaskCtx({
                          entityLabel: `${t("Switch")} ${s.code}`,
                          status: next,
                          zone: cab.zone,
                          tenantId: user?.tenantId,
                        });
                      } catch (e) {
                        toast.error(friendlyError(e, t("Update failed")));
                      }
                    })
                  }
                  title={
                    s.status === "active"
                      ? t("Disable switch")
                      : t("Enable switch")
                  }
                  aria-label={
                    s.status === "active"
                      ? t("Disable switch {code}", { code: s.code })
                      : t("Enable switch {code}", { code: s.code })
                  }
                >
                  {s.status === "active" ? (
                    <PowerOff className="size-3.5" />
                  ) : (
                    <Power className="size-3.5" />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-destructive hover:text-destructive"
                  onClick={() => setSwitchToRemove(s)}
                  title={t("Delete switch (archives if it has readings)")}
                  aria-label={t("Delete switch {code}", { code: s.code })}
                >
                  <Trash2 className="size-3.5" />
                </Button>
                {canClearHistory && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-8 p-0 text-muted-foreground hover:text-foreground"
                    onClick={() => setSwitchHistoryToClear(s)}
                    title={t("Delete history only (switch is kept)")}
                    aria-label={t("Delete history of switch {code}", {
                      code: s.code,
                    })}
                  >
                    <History className="size-3.5" />
                  </Button>
                )}
              </div>
            ),
          },
        ]
      : []),
  ];

  const cableCols: Column<CableRow>[] = [
    {
      key: "code",
      header: t("Cable"),
      value: (c) => c.code,
      render: (c) => (
        <Link to={`/app/network/cables/${c._id}`} className="font-mono text-xs text-primary hover:underline" title={t("View cable details")}>
          {c.code}
        </Link>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (c) => c.clientName,
      render: (c) =>
        c.clientId ? (
          <Link
            className="text-primary hover:underline"
            to={`/app/clients/${c.clientId}`}
          >
            {c.clientName}
          </Link>
        ) : (
          <span>{c.clientName}</span>
        ),
    },
    {
      key: "status",
      header: t("Status"),
      value: (c) => `${c.status}${c.waived ? " (waived)" : ""}`,
      render: (c) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status={c.status} />
          {c.waived && (
            <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
              <BadgePercent className="size-3" /> {t("waived")}
            </Badge>
          )}
        </span>
      ),
    },
    ...(canManageNetwork
      ? [
          {
            key: "actions",
            header: t("Actions"),
            sortable: false,
            align: "right" as const,
            render: (c: CableRow) => (
              <div className="flex items-center justify-end gap-0.5">
                <Button
                  variant="ghost"
                  size="sm"
                  className={
                    c.waived
                      ? "size-8 p-0 text-violet-600 dark:text-violet-300"
                      : "size-8 p-0 text-muted-foreground hover:text-foreground"
                  }
                  disabled={pendingAssetActions.has(c._id) || c.clientStatus === "archived"}
                  onClick={() =>
                    void performAssetAction(c._id, async () => {
                      try {
                        await updateCable({ id: c._id, waived: !c.waived });
                        toast.success(
                          !c.waived
                            ? t("{code} waived — excluded from billing", {
                                code: c.code,
                              })
                            : t("{code} back on normal billing", {
                                code: c.code,
                              }),
                        );
                      } catch (e) {
                        toast.error(friendlyError(e, t("Update failed")));
                      }
                    })
                  }
                  title={
                    c.waived
                      ? t("Remove waiver (resume billing)")
                      : t("Waive from billing")
                  }
                  aria-label={
                    c.waived
                      ? t("Remove waiver from cable {code}", { code: c.code })
                      : t("Waive cable {code} from billing", { code: c.code })
                  }
                >
                  <BadgePercent className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="size-8 p-0 text-muted-foreground hover:text-foreground"
                  disabled={
                    c.status === "archived" || pendingAssetActions.has(c._id)
                  }
                  onClick={() =>
                    void performAssetAction(c._id, async () => {
                      // Archived cables are out of service for good; don't
                      // offer the enable/disable toggle (valid transitions
                      // only: active ↔ suspended).
                      if (c.status !== "active" && c.status !== "suspended")
                        return;
                      const next =
                        c.status === "active" ? "suspended" : "active";
                      try {
                        await updateCable({ id: c._id, status: next });
                        toast.success(
                          t("{code} {state}", {
                            code: c.code,
                            state:
                              next === "active" ? t("enabled") : t("disabled"),
                          }),
                        );
                        setTaskCtx({
                          entityLabel: `${t("TV cable")} ${c.code}`,
                          status: next,
                          zone: cab.zone,
                          tenantId: user?.tenantId,
                        });
                      } catch (e) {
                        toast.error(friendlyError(e, t("Update failed")));
                      }
                    })
                  }
                  title={
                    c.status === "active"
                      ? t("Disable cable")
                      : t("Enable cable")
                  }
                  aria-label={
                    c.status === "active"
                      ? t("Disable cable {code}", { code: c.code })
                      : t("Enable cable {code}", { code: c.code })
                  }
                >
                  {c.status === "active" ? (
                    <PowerOff className="size-3.5" />
                  ) : (
                    <Power className="size-3.5" />
                  )}
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const uploadCols: Column<UploadRow>[] = [
    {
      key: "period",
      header: t("Period"),
      value: (u) => `${u.year}-${String(u.month).padStart(2, "0")}`,
      render: (u) => `${MONTH_NAMES[u.month - 1]} ${u.year}`,
    },
    {
      key: "image",
      header: t("Photo"),
      sortable: false,
      render: (u) =>
        u.imageUrl ? (
          <a
            href={u.imageUrl}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            <span className="inline-flex items-center gap-1">
              <Camera className="size-3.5" /> {t("View")}
            </span>
          </a>
        ) : (
          "—"
        ),
    },
    {
      key: "readings",
      header: t("Readings created"),
      align: "right",
      value: (u) => u.readingsCreated ?? 0,
      render: (u) => u.readingsCreated ?? 0,
    },
    {
      key: "status",
      header: t("AI status"),
      value: (u) => u.status,
      render: (u) => <StatusBadge status={u.status} />,
    },
    {
      key: "error",
      header: t("Note"),
      sortable: false,
      render: (u) => (
        <span className="text-xs text-muted-foreground">{u.error ?? ""}</span>
      ),
    },
  ];

  const focusCabinetLoaded = allCabinets.some((item) => item._id === cab._id);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 space-y-5 py-1 sm:px-6">
      {/* SECTION A — cabinet identity. Compact header strip, not a tall card:
          back affordance, prominent title (§6.1), grouped metadata chips. */}
      <div className="flex flex-wrap items-center gap-3 border-b pb-4">
        <Button asChild variant="ghost" size="icon" className="shrink-0">
          <Link to="/app/cabinets" aria-label={t("Back to cabinets")}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="flex min-w-0 items-center gap-2 truncate text-xl font-semibold tracking-tight sm:text-2xl">
            <Radio className="size-6 shrink-0 text-primary" />
            <span className="truncate">{cab.name}</span>
          </h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <span className="font-mono">{cab.code}</span>
            <Badge variant="outline" className="gap-1">
              {cab.kind === "tv" ? (
                <Tv className="size-3" />
              ) : (
                <Zap className="size-3" />
              )}
              {cab.kind === "tv" ? t("TV") : t("Electricity")}
            </Badge>
            <StatusBadge status={cab.status} />
          </p>
        </div>
      </div>

      {/* SECTION B — overview: 2/3 location+metrics, 1/3 photo (§7.1). */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="card-layered md:col-span-2 self-start">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <MapPin className="size-4 text-primary" /> {t("Location")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <p className="font-medium">{cab.location}</p>
            {cab.gpsLat != null && cab.gpsLng != null && (
              <p className="text-xs text-muted-foreground">
                {t("GPS:")} {cab.gpsLat.toFixed(5)}, {cab.gpsLng.toFixed(5)}
              </p>
            )}
            <Separator className="my-2" />
            {/* §7.5 — compact metric blocks: icon + dynamic count + label. */}
            <div className="flex flex-wrap gap-5">
              {cab.kind === "tv" ? (
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 text-base font-semibold text-foreground">
                    <Cable className="size-4 text-sky-600 dark:text-sky-300" />{" "}
                    {cableRows.length}
                  </span>
                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    {t("Cables loaded")}
                  </span>
                </span>
              ) : (
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 text-base font-semibold text-foreground">
                    <Zap className="size-4 text-amber-600 dark:text-amber-300" />{" "}
                    {switchRows.length}
                  </span>
                  <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    {t("Switches loaded")}
                  </span>
                </span>
              )}
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-base font-semibold text-foreground">
                  <Users className="size-4 text-primary" /> {loadedClientCount}
                </span>
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  {t("Clients loaded")}
                </span>
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="card-layered overflow-hidden self-start">
          <CardHeader className="pb-1">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Camera className="size-4 text-primary" /> {t("Cabinet photo")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {cab.photoUrl ? (
              <img
                src={cab.photoUrl}
                alt={t("{name} photo", { name: cab.name })}
                className="max-h-44 w-full rounded-lg border object-cover"
              />
            ) : (
              // §8.2 — compact empty state.
              <div className="flex h-20 flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-xs text-muted-foreground">
                <Camera className="size-4" />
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
                  {photoBusy
                    ? t("Uploading…")
                    : cab.photoUrl
                      ? t("Replace")
                      : t("Upload")}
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
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (currentCabinetId) setTabSelection({ cabinetId: currentCabinetId, value });
        }}
      >
        {/* §9 — compact tab bar: clear active state, count badges, no giant pills. */}
        {/* §9.6 — controlled horizontal scroll on narrow screens instead of
            overflowing the page. */}
        <div className="max-w-full overflow-x-auto">
          <TabsList className="h-9 w-fit max-w-none p-1">
            {cab.kind === "electricity" && (
              <TabsTrigger
                value="switches"
                className="h-7 gap-1.5 px-3 text-sm"
              >
                <Zap className="size-3.5" /> {t("Switches")}
                <Badge
                  variant="secondary"
                  className="rounded-full px-1.5 py-0 text-[10px] font-normal"
                >
                  {switchRows.length}
                </Badge>
              </TabsTrigger>
            )}
            {cab.kind === "tv" && (
              <TabsTrigger value="cables" className="h-7 gap-1.5 px-3 text-sm">
                <Cable className="size-3.5" /> {t("Cables")}
                <Badge
                  variant="secondary"
                  className="rounded-full px-1.5 py-0 text-[10px] font-normal"
                >
                  {cableRows.length}
                </Badge>
              </TabsTrigger>
            )}
            {cab.kind === "electricity" && (
              <TabsTrigger value="uploads" className="h-7 gap-1.5 px-3 text-sm">
                <UploadCloud className="size-3.5" /> {t("AI meter photos")}
                <Badge
                  variant="secondary"
                  className="rounded-full px-1.5 py-0 text-[10px] font-normal"
                >
                  {uploadRows.length}
                </Badge>
              </TabsTrigger>
            )}
            <TabsTrigger value="connected" className="h-7 gap-1.5 px-3 text-sm">
              <GitFork className="size-3.5" /> {t("Connected cabinets")}
            </TabsTrigger>
            {canViewCabinetNotes && (
              <TabsTrigger value="notes" className="h-7 gap-1.5 px-3 text-sm">
                <StickyNote className="size-3.5" /> {t("Notes")}
              </TabsTrigger>
            )}
            <TabsTrigger value="history" className="h-7 gap-1.5 px-3 text-sm">
              <History className="size-3.5" /> {t("History")}
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="connected" className="mt-3">
          {/* §12.1 — clean canvas container: subtle border, tight padding. */}
          <Card className="card-layered rounded-xl">
            <CardContent className="p-3">
              {cabinetPages.status === "LoadingFirstPage" ||
              topologyStatsPages.status === "LoadingFirstPage" ||
              (!focusCabinetLoaded && cabinetPages.status === "LoadingMore") ||
              suspendedSwitchPages.status === "LoadingFirstPage" ? (
                <p className="text-sm text-muted-foreground">
                  {t(focusCabinetLoaded ? "Loading topology…" : "Loading this cabinet's connections…")}
                </p>
              ) : (
                <div className="space-y-3">
                  {(cabinetPages.status !== "Exhausted" ||
                    suspendedSwitchPages.status !== "Exhausted" ||
                    topologyStatsPages.results.length < allCabinets.length) && (
                    <p className="text-xs text-muted-foreground" role="status">
                      {t(
                        "Connection and status data are limited to loaded pages. Cabinet capacity and client counts load automatically for the visible pages.",
                      )}
                    </p>
                  )}
                  <CabinetTree
                    cabinets={treeCabinets}
                    focusCabinetId={cab._id}
                    focusMode
                  />
                  {(cabinetPages.status === "CanLoadMore" ||
                    cabinetPages.status === "LoadingMore" ||
                    suspendedSwitchPages.status === "CanLoadMore" ||
                    suspendedSwitchPages.status === "LoadingMore" ||
                    cabinetPages.results.length > 0 ||
                    suspendedSwitchPages.results.length > 0) && (
                    <div className="flex flex-wrap gap-2">
                      <CursorPaginationSummary
                        recordCount={cabinetPages.results.length}
                        pageSize={50}
                        hasMore={cabinetPages.status !== "Exhausted"}
                        label={t("Cabinets")}
                      />
                      {(cabinetPages.status === "CanLoadMore" ||
                        cabinetPages.status === "LoadingMore") && (
                        <CursorNextButton
                          size="sm"
                          loading={cabinetPages.status === "LoadingMore"}
                          onClick={() => cabinetPages.loadMore(50)}
                        />
                      )}
                      <CursorPaginationSummary
                        recordCount={suspendedSwitchPages.results.length}
                        pageSize={50}
                        hasMore={suspendedSwitchPages.status !== "Exhausted"}
                        label={t("Switches")}
                      />
                      {(suspendedSwitchPages.status === "CanLoadMore" ||
                        suspendedSwitchPages.status === "LoadingMore") && (
                        <CursorNextButton
                          size="sm"
                          loading={
                            suspendedSwitchPages.status === "LoadingMore"
                          }
                          onClick={() => suspendedSwitchPages.loadMore(50)}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        {canViewCabinetNotes && (
          <TabsContent value="notes" className="mt-3">
            <InternalNotesPanel
              notes={notePages.results ?? []}
              isLoading={notePages.status === "LoadingFirstPage"}
              hasMore={notePages.status === "CanLoadMore"}
              isLoadingMore={notePages.status === "LoadingMore"}
              isSaving={notesSaving}
              onAdd={saveCabinetNote}
              onUpdate={editCabinetNote}
              onDelete={removeCabinetNote}
              onLoadMore={() => notePages.loadMore(25)}
            />
          </TabsContent>
        )}
        <TabsContent value="history" className="mt-3">
          <HistoryTimeline
            entity="cabinets"
            entityId={cab._id}
            title={t("Cabinet history")}
            canClear={canClearHistory}
          />
        </TabsContent>
        {cab.kind === "electricity" && (
          <TabsContent value="switches" className="mt-4 space-y-3">
            {canManageNetwork && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMapKind("switch")}
                >
                  <Link2 className="mr-1.5 size-4" /> {t("Map existing")}
                </Button>
                <Button size="sm" onClick={() => setAddSwitchOpen(true)}>
                  <Plus className="mr-1.5 size-4" /> {t("New switch")}
                </Button>
              </div>
            )}
            {switchPages.status === "LoadingFirstPage" ? (
              <p className="text-sm text-muted-foreground">
                {t("Loading switches…")}
              </p>
            ) : (
              <DataTable
                columns={switchCols}
                rows={switchRows}
                rowKey={(s) => s._id}
                pageSize={50}
                maxPageSize={50}
                hasMoreRows={switchPages.status === "CanLoadMore"}
                isLoadingMore={switchPages.status === "LoadingMore"}
                onLoadMore={(pageSize) => switchPages.loadMore(pageSize)}
                emptyState={
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Gauge className="size-4" />{" "}
                    {t("No switches attached to this cabinet")}
                  </span>
                }
              />
            )}
            {switchPages.status !== "Exhausted" &&
              switchPages.status !== "LoadingFirstPage" && (
                <p className="text-xs text-muted-foreground" role="status">
                  {t(
                    "Showing {count} loaded rows; use Next to see additional attached assets.",
                    { count: switchRows.length },
                  )}
                </p>
              )}
          </TabsContent>
        )}
        {cab.kind === "tv" && (
          <TabsContent value="cables" className="mt-4 space-y-3">
            {canManageNetwork && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMapKind("cable")}
                >
                  <Link2 className="mr-1.5 size-4" /> {t("Map existing")}
                </Button>
                <Button size="sm" onClick={() => setAddCableOpen(true)}>
                  <Plus className="mr-1.5 size-4" /> {t("New cable")}
                </Button>
              </div>
            )}
            {cablePages.status === "LoadingFirstPage" ? (
              <p className="text-sm text-muted-foreground">
                {t("Loading cables…")}
              </p>
            ) : (
              <DataTable
                columns={cableCols}
                rows={cableRows}
                rowKey={(c) => c._id}
                pageSize={50}
                maxPageSize={50}
                hasMoreRows={cablePages.status === "CanLoadMore"}
                isLoadingMore={cablePages.status === "LoadingMore"}
                onLoadMore={(pageSize) => cablePages.loadMore(pageSize)}
                emptyState={
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Cable className="size-4" />{" "}
                    {t("No TV cables attached to this cabinet")}
                  </span>
                }
              />
            )}
            {cablePages.status !== "Exhausted" &&
              cablePages.status !== "LoadingFirstPage" && (
                <p className="text-xs text-muted-foreground" role="status">
                  {t(
                    "Showing {count} loaded rows; use Next to see additional attached assets.",
                    { count: cableRows.length },
                  )}
                </p>
              )}
          </TabsContent>
        )}
        {cab.kind === "electricity" && (
          <TabsContent value="uploads" className="mt-4">
            {uploadPages.status === "LoadingFirstPage" ? (
              <p className="text-sm text-muted-foreground">
                {t("Loading uploads…")}
              </p>
            ) : (
              <DataTable
                columns={uploadCols}
                rows={uploadRows}
                rowKey={(u) => u._id}
                pageSize={20}
                maxPageSize={20}
                hasMoreRows={uploadPages.status === "CanLoadMore"}
                isLoadingMore={uploadPages.status === "LoadingMore"}
                onLoadMore={(pageSize) => uploadPages.loadMore(pageSize)}
                emptyState={
                  <span className="flex items-center gap-2 text-sm text-muted-foreground">
                    <UploadCloud className="size-4" />{" "}
                    {t("No meter photos uploaded for this cabinet")}
                  </span>
                }
              />
            )}
            {uploadPages.status !== "Exhausted" &&
              uploadPages.status !== "LoadingFirstPage" && (
                <p className="text-xs text-muted-foreground" role="status">
                  {t(
                    "Showing {count} loaded rows; use Next to see additional attached assets.",
                    { count: uploadRows.length },
                  )}
                </p>
              )}
          </TabsContent>
        )}
      </Tabs>

      {/* After a status change, offer to create the follow-up task */}
      <StatusTaskPrompt
        ctx={taskCtx}
        onOpenChange={(o) => {
          if (!o) setTaskCtx(null);
        }}
      />

      {/* Add cable dialog */}
      <Dialog
        open={addCableOpen}
        onOpenChange={(open) => {
          setAddCableOpen(open);
          if (!open && !busy) resetCableForm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Cable className="size-5 text-sky-600 dark:text-sky-300" />{" "}
              {t("New TV cable in {name}", { name: cab.name })}
            </DialogTitle>
            <DialogDescription>
              {t(
                "The cable will be attached to this TV cabinet and billed to the selected client.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("Client")}</Label>
              <SearchCombobox
                value={ncClientId}
                onValueChange={(value) => setNcClientId(selectClient(value))}
                searchValue={clientSearch}
                onSearchValueChange={setClientSearch}
                options={clientOptions}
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
              <Label>{t("Cable code")}</Label>
              <Input
                maxLength={LIMITS.code}
                value={ncCode}
                onChange={(e) => setNcCode(e.target.value)}
                placeholder={t("e.g. TV-014")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Pricing")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={ncMode}
                  onChange={(e) => {
                    if (isPricingMode(e.target.value)) {
                      setNcMode(e.target.value);
                      if (e.target.value !== "fixed") setNcPrice("");
                      if (e.target.value !== "percent") setNcPercent("");
                    }
                  }}
                >
                  <option value="official">{t("Official price")}</option>
                  <option value="fixed">{t("Fixed override")}</option>
                  <option value="percent">{t("% of official")}</option>
                </select>
              </div>
              {ncMode === "fixed" && (
                <div className="space-y-1.5">
                  <Label>
                    {t("Monthly price override ({currency})", { currency })}
                  </Label>
                  <Input
                    maxLength={LIMITS.numeric}
                    value={ncPrice}
                    onChange={(e) => setNcPrice(e.target.value)}
                    placeholder={t("Default: {money}", {
                      money: fmtMoney(
                        settings?.defaultCablePrice ?? 0,
                        currency,
                      ),
                    })}
                    inputMode="decimal"
                  />
                </div>
              )}
              {ncMode === "percent" && (
                <div className="space-y-1.5">
                  <Label>{t("Percent")}</Label>
                  <Input
                    maxLength={LIMITS.numeric}
                    value={ncPercent}
                    onChange={(e) => setNcPercent(e.target.value)}
                    placeholder={t("e.g. 50")}
                    inputMode="numeric"
                  />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAddCableOpen(false);
                resetCableForm();
              }}
            >
              {t("Cancel")}
            </Button>
            <Button onClick={submitNewCable} disabled={busy}>
              {t("Add cable")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add switch dialog */}
      <Dialog
        open={addSwitchOpen}
        onOpenChange={(open) => {
          setAddSwitchOpen(open);
          if (!open && !busy) resetSwitchForm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="size-5 text-amber-600 dark:text-amber-300" />{" "}
              {t("New switch in {name}", { name: cab.name })}
            </DialogTitle>
            <DialogDescription>
              {t(
                "The switch will be attached to this electricity cabinet and billed to the selected client.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t("Client")}</Label>
              <SearchCombobox
                value={nsClientId}
                onValueChange={(value) => setNsClientId(selectClient(value))}
                searchValue={clientSearch}
                onSearchValueChange={setClientSearch}
                options={clientOptions}
                placeholder={t("Select client…")}
                searchPlaceholder={t("Search client name or code…")}
                emptyText={
                  clientSearch.trim().length < 2
                    ? t("Type at least 2 characters to search.")
                    : t("No clients found.")
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Switch code")}</Label>
                <Input
                  maxLength={LIMITS.code}
                  value={nsCode}
                  onChange={(e) => setNsCode(e.target.value)}
                  placeholder={t("e.g. SW-201")}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("Cable code")}</Label>
                <Input
                  maxLength={LIMITS.code}
                  value={nsCableCode}
                  onChange={(e) => setNsCableCode(e.target.value)}
                  placeholder={t("e.g. CB-101")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Type")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={selectedNsType}
                  disabled={
                    settings === undefined ||
                    configuredSwitchTypeOptions.length === 0
                  }
                  onChange={(e) => setNsType(e.target.value)}
                >
                  <option value="">{t("Select switch type…")}</option>
                  {configuredSwitchTypeOptions.map((ty) => (
                    <option key={ty} value={ty}>
                      {ty}
                    </option>
                  ))}
                </select>
                {settings && configuredSwitchTypeOptions.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Configure switch types in Settings → Electricity first",
                    )}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>{t("Billing mode")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={nsMode}
                  onChange={(e) => {
                    if (
                      e.target.value === "fixed" ||
                      e.target.value === "consumption"
                    ) {
                      setNsMode(e.target.value);
                    }
                  }}
                >
                  <option value="fixed">{t("Fixed sum")}</option>
                  <option value="consumption">{t("Per kWh")}</option>
                </select>
              </div>
            </div>
            {nsPriceMode === "fixed" && (
              <div className="space-y-1.5">
                <Label>
                  {t(
                    nsMode === "consumption"
                      ? "Fixed price per kWh ({currency})"
                      : "Fixed price override ({currency})",
                    { currency },
                  )}
                </Label>
                <Input
                  maxLength={LIMITS.numeric}
                  value={nsPrice}
                  onChange={(e) => setNsPrice(e.target.value)}
                  placeholder={t("Leave empty for default")}
                  inputMode="decimal"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t("Pricing")}</Label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={nsPriceMode}
                  onChange={(e) => {
                    if (isPricingMode(e.target.value)) {
                      setNsPriceMode(e.target.value);
                      if (e.target.value !== "fixed") setNsPrice("");
                      if (e.target.value !== "percent") setNsPercent("");
                    }
                  }}
                >
                  <option value="official">{t("Official price")}</option>
                  <option value="fixed">{t("Fixed override")}</option>
                  <option value="percent">{t("% of official")}</option>
                </select>
              </div>
              {nsPriceMode === "percent" && (
                <div className="space-y-1.5">
                  <Label>{t("Percent")}</Label>
                  <Input
                    maxLength={LIMITS.numeric}
                    value={nsPercent}
                    onChange={(e) => setNsPercent(e.target.value)}
                    placeholder={t("e.g. 50")}
                    inputMode="numeric"
                  />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAddSwitchOpen(false);
                resetSwitchForm();
              }}
            >
              {t("Cancel")}
            </Button>
            <Button onClick={submitNewSwitch} disabled={busy}>
              {t("Add switch")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Map an existing cable/switch into this cabinet */}
      <Dialog
        open={mapKind !== null}
        onOpenChange={(open) => {
          if (!open) {
            setMapKind(null);
            setMapSearch("");
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {mapKind === "cable" ? (
                <Cable className="size-5 text-sky-600 dark:text-sky-300" />
              ) : (
                <Zap className="size-5 text-amber-600 dark:text-amber-300" />
              )}
              {t("Map existing {kind} to {name}", {
                kind: mapKind === "cable" ? t("cable") : t("switch"),
                name: cab.name,
              })}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Pick a {kind} attached to another {source} cabinet. It moves here; billing is unaffected.",
                {
                  kind: mapKind === "cable" ? t("cable") : t("switch"),
                  source: mapKind === "cable" ? t("TV") : t("Electricity"),
                },
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={mapSearch}
              onChange={(e) => setMapSearch(e.target.value)}
              placeholder={t("Search by {kind} code…", {
                kind: mapKind ?? t("item"),
              })}
              className="pl-8"
              autoFocus
            />
          </div>
          <ScrollArea className="h-64 rounded-md border">
            <div className="p-1">
              {mapItems === undefined ? (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  {t("Loading items…")}
                </p>
              ) : mapItems.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  {t("No items found")}
                </p>
              ) : (
                mapItems?.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={mappingId !== null}
                    onClick={() => mapExisting(item)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {mapKind === "cable" ? (
                        <Cable className="size-4 shrink-0 text-sky-600 dark:text-sky-300" />
                      ) : (
                        <Zap className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
                      )}
                      <span className="truncate font-mono text-xs font-medium">
                        {item.code}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {item.meta}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {item.clientName}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {item.currentCabinetCode}
                      </span>
                    </span>
                    <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ))
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={switchToRemove !== null}
        onOpenChange={(open) => !open && setSwitchToRemove(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Remove switch {code}?", { code: switchToRemove?.code ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "Switches with meter readings are archived to preserve billing history.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={assetActionPending}>
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={assetActionPending}
              onClick={async () => {
                if (!switchToRemove) return;
                setAssetActionPending(true);
                try {
                  await removeSwitch({ id: switchToRemove._id });
                  toast.success(t("Switch removed"));
                  setSwitchToRemove(null);
                } catch (e) {
                  toast.error(friendlyError(e, t("Failed")));
                } finally {
                  setAssetActionPending(false);
                }
              }}
            >
              {t("Remove switch")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={switchHistoryToClear !== null}
        onOpenChange={(open) => !open && setSwitchHistoryToClear(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Delete the history of {code}?", {
                code: switchHistoryToClear?.code ?? "",
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This permanently removes this switch's past history. The removal itself will be recorded.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={assetActionPending}>
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={assetActionPending}
              onClick={async () => {
                if (!switchHistoryToClear) return;
                setAssetActionPending(true);
                try {
                  const res = await clearSwitchHistory({
                    id: switchHistoryToClear._id,
                  });
                  toast.success(
                    t("Deleted {count} history entry(ies)", {
                      count: res.removed,
                    }),
                  );
                  setSwitchHistoryToClear(null);
                } catch (e) {
                  toast.error(friendlyError(e, t("Delete failed")));
                } finally {
                  setAssetActionPending(false);
                }
              }}
            >
              {t("Delete history")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
