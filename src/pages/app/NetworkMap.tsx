import { usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NetworkTopologyExplorer } from "@/components/NetworkTopologyExplorer";
import { type TopologyView } from "@/lib/network-topology-layout";
import { assessCabinetImpact, assessCabinetOutage } from "@/lib/cabinet-impact";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import {
  DEFAULT_NETWORK_MAP_CENTER,
  isValidMapCoordinate,
  primaryMapCluster,
} from "@/lib/network-map-viewport";
import { useLanguage } from "@/lib/i18n";
import {
  MapPin,
  Navigation,
  Radio,
  Tv,
  Zap,
  LocateFixed,
  ArrowUpRight,
  GitFork,
  Gauge,
  UsersRound,
  AlertTriangle,
  Search,
  Network,
  X,
} from "lucide-react";

type Cabinet = FunctionReturnType<
  typeof api.cabinets.topologyPage
>["page"][number];

const STATUS_COLORS: Record<string, string> = {
  operational: "#10b981",
  maintenance: "#f59e0b",
  offline: "#f43f5e",
};
function cabinetPinIcon(
  kind: string,
  status: string,
  selected = false,
  simulated: "tripped" | "no-supply" | undefined = undefined,
): L.DivIcon {
  const ring = selected
    ? "#6366f1"
    : simulated
      ? "#ef4444"
      : "rgba(0,0,0,0.18)";
  const glyph = kind === "tv" ? "▶" : "⚡";
  const size = selected ? 38 : 30;
  const background = simulated ? "#ef4444" : (STATUS_COLORS[status] ?? "#64748b");
  const borderStyle = simulated === "no-supply" ? "dashed" : "solid";
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;
      background:${background};
      border:3px ${borderStyle} ${ring};
      ${selected ? "box-shadow:0 0 0 6px rgba(99,102,241,.25),0 2px 6px rgba(0,0,0,.35);" : "box-shadow:0 2px 6px rgba(0,0,0,.35);"}
      transform:rotate(-45deg);
      display:flex;align-items:center;justify-content:center;
    "><span style="transform:rotate(45deg);color:#fff;font-size:12px;font-weight:700;line-height:1">${glyph}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -28],
  });
}

export default function NetworkMap() {
  const { t } = useLanguage();
  const cabinetPages = usePaginatedQuery(
    api.cabinets.topologyPage,
    {},
    { initialNumItems: 50 },
  );
  const cabinets = cabinetPages.results;
  const cabinetPageStatus = cabinetPages.status;
  const loadMoreCabinets = cabinetPages.loadMore;
  const topologyStatsPages = usePaginatedQuery(
    api.cabinets.topologyStatsPage,
    {},
    { initialNumItems: 8 },
  );
  const topologyStatsResults = topologyStatsPages.results;
  const topologyStatsStatus = topologyStatsPages.status;
  const loadMoreTopologyStats = topologyStatsPages.loadMore;
  const settings = useQuery(api.settings.get, {});

  const [view, setView] = useState<"map" | TopologyView>("map");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [cabinetSearch, setCabinetSearch] = useState<string>("");
  const [searchOpen, setSearchOpen] = useState(false);
  // Debounced: every applied change rebuilds the Leaflet layer, so typing must
  // not re-create the map on each keystroke.
  const [searchTerm, setSearchTerm] = useState<string>("");
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSearchTerm(cabinetSearch.trim().toLowerCase()),
      250,
    );
    return () => window.clearTimeout(timer);
  }, [cabinetSearch]);
  // Click-to-locate selection (NOT navigation — double-click opens details).
  const [selected, setSelected] = useState<string | null>(null);
  const [simulatedCabinetIds, setSimulatedCabinetIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingSimulationId, setPendingSimulationId] = useState<string | null>(null);
  // Both map views need the complete tenant topology so filters, connections,
  // impact estimates, and map pins never silently represent only page one.
  useEffect(() => {
    if (cabinetPageStatus === "CanLoadMore") {
      loadMoreCabinets(50);
    }
  }, [cabinetPageStatus, loadMoreCabinets]);
  const navigate = useNavigate();
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: L.Marker; kind: string; status: string }>>(new Map());
  const flowLinesRef = useRef<Array<{
    line: L.Polyline;
    fromId: string;
    toId: string;
    degraded: boolean;
  }>>([]);

  // Zone options: configured zones first, then any zone seen on cabinets.
  const zoneOptions = useMemo(() => {
    const configured = settings?.zones ?? [];
    const seen = new Set(configured.map((z) => z.toLowerCase()));
    const extra: string[] = [];
    for (const c of cabinets ?? []) {
      if (c.zone && !seen.has(c.zone.toLowerCase())) {
        seen.add(c.zone.toLowerCase());
        extra.push(c.zone);
      }
    }
    return [...configured, ...extra].sort((a, b) => a.localeCompare(b));
  }, [settings, cabinets]);

  const cabinetById = useMemo(() => {
    const m = new Map<string, Cabinet>();
    for (const c of cabinets ?? []) m.set(c._id, c);
    return m;
  }, [cabinets]);
  const selectedCabinet = selected ? cabinetById.get(selected) : undefined;

  const topologyStatsById = useMemo(
    () => new Map(topologyStatsResults.map((item) => [item.cabinetId, item])),
    [topologyStatsResults],
  );

  // Keep summaries aligned with the cabinets currently loaded. This avoids
  // scanning an entire large tenant while the operator is paging the map.
  useEffect(() => {
    if (pendingSimulationId) return;
    if (
      topologyStatsStatus === "CanLoadMore" &&
      (topologyStatsResults.length < cabinets.length || cabinetPageStatus === "Exhausted")
    ) {
      const missingSummaries = cabinets.length - topologyStatsResults.length;
      loadMoreTopologyStats(missingSummaries > 0 ? Math.min(8, missingSummaries) : 8);
    }
  }, [cabinets.length, cabinetPageStatus, topologyStatsStatus, topologyStatsResults.length, loadMoreTopologyStats, pendingSimulationId]);

  const enrichedCabinets = useMemo(
    () => cabinets.map((cabinet) => ({
      id: cabinet._id,
      parentId: cabinet.parentCabinetId,
      code: cabinet.code,
      name: cabinet.name,
      status: cabinet.status,
      kind: cabinet.kind,
      zone: cabinet.zone,
      location: cabinet.location,
      amperage: topologyStatsById.get(cabinet._id)?.amperage,
      switchCount: topologyStatsById.get(cabinet._id)?.switchCount,
      customerCount: topologyStatsById.get(cabinet._id)?.customerCount,
    })),
    [cabinets, topologyStatsById],
  );

  const impactInputs = useMemo(
    () => cabinets.map((cabinet) => ({
      id: cabinet._id,
      parentId: cabinet.parentCabinetId,
      amperage: topologyStatsById.get(cabinet._id)?.amperage,
      switchCount: topologyStatsById.get(cabinet._id)?.switchCount,
      customerCount: topologyStatsById.get(cabinet._id)?.customerCount,
    })),
    [cabinets, topologyStatsById],
  );

  const impactAssessment = useMemo(
    () =>
      selected
        ? assessCabinetImpact(impactInputs, selected)
        : null,
    [impactInputs, selected],
  );

  const completeNetworkLoaded =
    cabinetPages.status === "Exhausted" &&
    topologyStatsStatus === "Exhausted";

  const effectiveSimulatedCabinetIds = useMemo(() => {
    const ids = new Set(simulatedCabinetIds);
    if (pendingSimulationId && completeNetworkLoaded) ids.add(pendingSimulationId);
    return ids;
  }, [simulatedCabinetIds, pendingSimulationId, completeNetworkLoaded]);
  const outageAssessment = useMemo(
    () => assessCabinetOutage(impactInputs, effectiveSimulatedCabinetIds),
    [impactInputs, effectiveSimulatedCabinetIds],
  );
  const simulatedAffectedIds = useMemo(
    () => new Set(outageAssessment?.affectedCabinetIds ?? []),
    [outageAssessment],
  );

  // A simulation needs a complete tenant topology and all per-cabinet
  // summaries. Load the remaining cursor pages only after the operator asks.
  useEffect(() => {
    if (!pendingSimulationId) return;
    // The general map loader owns cabinet pagination; wait for it to finish
    // before exhausting the per-cabinet summary cursor for this simulation.
    if (cabinetPageStatus !== "Exhausted") return;
    if (topologyStatsStatus === "CanLoadMore") {
      loadMoreTopologyStats(8);
      return;
    }
    if (topologyStatsStatus === "LoadingFirstPage" || topologyStatsStatus === "LoadingMore") return;
    // Once both streams are exhausted, the pending ID is included in the
    // derived simulation set. User interaction commits or clears it.
  }, [
    pendingSimulationId,
    cabinetPageStatus,
    topologyStatsStatus,
    completeNetworkLoaded,
    loadMoreTopologyStats,
  ]);
  // ── Filtering ──────────────────────────────────────────────────────────────
  // Search narrows the map to matching cabinets (name, code, zone, location) so
  // an operator can locate one cabinet without scanning every pin. It is applied
  // before the map fits its bounds, so a single match zooms straight to it.
  const filteredCabinets = useMemo(
    () =>
      (cabinets ?? []).filter((c) => {
        if (kindFilter !== "all" && c.kind !== kindFilter) return false;
        if (zoneFilter !== "all" && (c.zone ?? "") !== zoneFilter) return false;
        if (statusFilter !== "all" && c.status !== statusFilter) return false;
        if (!searchTerm) return true;
        return [c.name, c.code, c.zone ?? "", c.location ?? ""].some((value) =>
          (value ?? "").toLowerCase().includes(searchTerm),
        );
      }),
    [cabinets, kindFilter, zoneFilter, statusFilter, searchTerm],
  );

  const formatMetric = (value: number | null | undefined, suffix = "") =>
    value == null ? "—" : `${Math.round(value).toLocaleString()}${suffix}`;
  const selectedCabinetSummary = selectedCabinet
    ? topologyStatsById.get(selectedCabinet._id)
    : undefined;

  // Pins to render for the active view.
  const geo = useMemo(() => {
    if (view === "map" && cabinetPages.status === "Exhausted") {
      return filteredCabinets
        .filter((c) => c.gpsLat != null && c.gpsLng != null && isValidMapCoordinate(c.gpsLat, c.gpsLng))
        .map((c) => ({ id: c._id, lat: c.gpsLat!, lng: c.gpsLng! }));
    }
    return [];
  }, [view, cabinetPages.status, filteredCabinets]);

  const missing = useMemo(
    () => filteredCabinets.filter((c) => c.gpsLat == null || c.gpsLng == null || !isValidMapCoordinate(c.gpsLat, c.gpsLng)),
    [filteredCabinets],
  );

  // Flow edges: parent → child feed lines between cabinets that both have GPS
  // and are both visible under the current filters. Orphans (parent missing or
  // filtered out) are skipped so the map never draws half-severed lines.
  const flowEdges = useMemo(() => {
    const visible = new Set(filteredCabinets.map((c) => c._id));
    const edges: Array<{ from: Cabinet; to: Cabinet }> = [];
    for (const c of filteredCabinets) {
      if (!c.parentCabinetId || !visible.has(c.parentCabinetId)) continue;
      const parent = cabinetById.get(c.parentCabinetId);
      if (!parent || parent.gpsLat == null || parent.gpsLng == null || !isValidMapCoordinate(parent.gpsLat, parent.gpsLng)) continue;
      if (c.gpsLat == null || c.gpsLng == null || !isValidMapCoordinate(c.gpsLat, c.gpsLng)) continue;
      edges.push({ from: parent, to: c });
    }
    return edges;
  }, [filteredCabinets, cabinetById]);

  // Click-to-locate: center the map on the cabinet, set selection highlight.
  // (Double-click navigates to the details page — see marker handlers.)
  const selectCabinet = (cabinetId: string) => {
    setSelected(cabinetId);
    const map = mapRef.current;
    const cab = cabinetById.get(cabinetId);
    if (map && cab?.gpsLat != null && cab.gpsLng != null && isValidMapCoordinate(cab.gpsLat, cab.gpsLng)) {
      map.flyTo([cab.gpsLat, cab.gpsLng], Math.max(map.getZoom(), 15), {
        duration: 0.6,
      });
    }
  };

  // Selected id readable inside the map effect without re-triggering it.
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  // The map container is ALWAYS mounted (never conditional in JSX) and
  // accessed via ref — this is what makes "Map container not found" impossible:
  // Leaflet only initializes against a node React has already committed.
  const containerRef = useRef<HTMLDivElement | null>(null);

  // ── Map rendering ──────────────────────────────────────────────────────────
  useEffect(() => {
    const markerRegistry = markersRef.current;
    const container = containerRef.current;
    if (!container || view !== "map") return;
    let map: L.Map;
    try {
      map = L.map(container, { scrollWheelZoom: true });
    } catch {
      return; // container already initialized (StrictMode remount edge)
    }
    mapRef.current = map;
    map.setView([DEFAULT_NETWORK_MAP_CENTER.lat, DEFAULT_NETWORK_MAP_CENTER.lng], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    const focusPoints = primaryMapCluster(geo);
    const focusIds = new Set(focusPoints.map((point) => point.id));
    const bounds = L.latLngBounds(
      focusPoints.map((point) => [point.lat, point.lng] as [number, number]),
    );
    flowLinesRef.current = [];

    // Flow lines first (under markers): parent cabinet feeds child cabinet.
    // Animated dashed stroke conveys direction of flow parent → child.
    for (const e of flowEdges) {
      const broken =
        e.to.status !== "operational" || e.from.status !== "operational";
      const impacted = simulatedAffectedIds.has(e.from._id) || simulatedAffectedIds.has(e.to._id);
      const line = L.polyline(
        [
          [e.from.gpsLat!, e.from.gpsLng!],
          [e.to.gpsLat!, e.to.gpsLng!],
        ],
        {
          color: impacted ? "#ef4444" : broken ? "#f59e0b" : "#6366f1",
          weight: impacted ? 3 : broken ? 2 : 2.5,
          opacity: impacted ? 0.9 : broken ? 0.55 : 0.75,
          dashArray: impacted ? "7 6" : "6 8",
          className: "cabinet-flow-line",
        },
      ).addTo(map);
      flowLinesRef.current.push({
        line,
        fromId: e.from._id,
        toId: e.to._id,
        degraded: broken,
      });
      // Leaflet parses string tooltips as HTML; cabinet codes are tenant input.
      const tooltip = document.createElement("span");
      tooltip.textContent = `${e.from.code} → ${e.to.code}${broken ? ` ${t("(degraded feed)")}` : ""}`;
      line.bindTooltip(tooltip, { sticky: true });
    }

    if (view === "map") {
      for (const c of filteredCabinets) {
        if (c.gpsLat == null || c.gpsLng == null || !isValidMapCoordinate(c.gpsLat, c.gpsLng)) continue;
        const marker = L.marker([c.gpsLat, c.gpsLng], {
          icon: cabinetPinIcon(
            c.kind,
            c.status,
            selectedRef.current === c._id,
            simulatedAffectedIds.has(c._id)
              ? effectiveSimulatedCabinetIds.has(c._id) ? "tripped" : "no-supply"
              : undefined,
          ),
          title: `${c.code} · ${c.status}`,
          keyboard: true,
        }).addTo(map);
        // Single click = locate/select; double click = open details.
        marker.on("click", () => selectCabinet(c._id));
        marker.on("dblclick", () => navigate(`/app/cabinets/${c._id}`));
        markerRegistry.set(c._id, {
          marker,
          kind: c.kind,
          status: c.status,
        });
        if (focusIds.has(c._id)) bounds.extend([c.gpsLat, c.gpsLng]);
      }
    }

    const resizeFrame = window.requestAnimationFrame(() => {
      if (mapRef.current !== map) return;
      map.invalidateSize({ pan: false });
      if (bounds.isValid()) map.fitBounds(bounds.pad(0.25), { maxZoom: 16 });
    });
    return () => {
      window.cancelAnimationFrame(resizeFrame);
      map.remove();
      mapRef.current = null;
      markerRegistry.clear();
      flowLinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    geo,
    view,
    filteredCabinets,
    cabinetById,
    flowEdges,
  ]);

  // Selection highlight: re-icon the affected markers without rebuilding the
  // whole map (click-to-locate must never reinitialize Leaflet).
  useEffect(() => {
    for (const [id, entry] of markersRef.current) {
      const isSel = id === selected;
      const simulated = simulatedAffectedIds.has(id)
        ? effectiveSimulatedCabinetIds.has(id) ? "tripped" : "no-supply"
        : undefined;
      entry.marker.setIcon(cabinetPinIcon(entry.kind, entry.status, isSel, simulated));
    }
  }, [selected, view, simulatedAffectedIds, effectiveSimulatedCabinetIds]);

  useEffect(() => {
    for (const { line, fromId, toId, degraded } of flowLinesRef.current) {
      const impacted = simulatedAffectedIds.has(fromId) || simulatedAffectedIds.has(toId);
      line.setStyle({
        color: impacted ? "#ef4444" : degraded ? "#f59e0b" : "#6366f1",
        weight: impacted ? 3 : degraded ? 2 : 2.5,
        opacity: impacted ? 0.9 : degraded ? 0.55 : 0.75,
        dashArray: impacted ? "7 6" : "6 8",
      });
    }
  }, [simulatedAffectedIds]);

  const toggleSelectedSimulation = () => {
    if (!selectedCabinet || (pendingSimulationId && !completeNetworkLoaded)) return;
    const next = new Set(effectiveSimulatedCabinetIds);
    if (next.has(selectedCabinet._id)) {
      next.delete(selectedCabinet._id);
      setSimulatedCabinetIds(next);
      if (pendingSimulationId === selectedCabinet._id) setPendingSimulationId(null);
      return;
    }
    next.add(selectedCabinet._id);
    setSimulatedCabinetIds(next);
    setPendingSimulationId(null);
  };

  return (
    <div className="w-full min-w-0 space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Navigation className="size-6 text-primary" /> {t("Network map")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {view !== "map"
            ? t("Explore cabinet connections in vertical, spider, or horizontal layouts.")
            : t("View cabinet locations and recorded feed paths on the map.")}{" "}
          {view === "map" &&
            t("Click a pin to locate it · double-click to open details.")}
        </p>
      </div>

      {view === "map" && selectedCabinet && (
        <Card className="card-layered">
          <CardContent className="flex flex-col gap-4 p-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle className={`size-4 shrink-0 ${effectiveSimulatedCabinetIds.size ? "text-destructive" : "text-amber-600"}`} />
                {effectiveSimulatedCabinetIds.size
                  ? t("Simulated impact totals")
                  : t("Potential impact totals")} · {selectedCabinet.code}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {effectiveSimulatedCabinetIds.size > 0
                  ? t("Simulation is active: totals include selected cabinets and their recorded downstream links. This does not represent live supply.")
                  : t("Estimate follows this cabinet's recorded downstream links. It does not represent live supply.")} {t("Customer links are summed per cabinet and can repeat across cabinets.")}
              </p>
              {effectiveSimulatedCabinetIds.size > 0 && (
                <p className="mt-1 text-xs font-medium text-destructive" role="status" aria-live="polite">
                  {t("{count} cabinets simulated off", { count: effectiveSimulatedCabinetIds.size })}
                </p>
              )}
            </div>
            {completeNetworkLoaded && (outageAssessment || impactAssessment) ? (
              <div
                className="grid w-full grid-cols-2 gap-x-5 gap-y-3 text-xs sm:grid-cols-4 xl:w-auto xl:min-w-[34rem]"
                aria-live="polite"
                aria-label={effectiveSimulatedCabinetIds.size ? t("Simulated impact totals") : t("Potential impact totals")}
              >
                <ImpactMetric label={t("Total rated amperage")} value={formatMetric((outageAssessment ?? impactAssessment)!.amperage, " A")} />
                <ImpactMetric label={t("Linked customers")} value={formatMetric((outageAssessment ?? impactAssessment)!.customerCount)} />
                <ImpactMetric label={t("Total cabinets")} value={formatMetric((outageAssessment ?? impactAssessment)!.affectedCabinetCount)} />
                <ImpactMetric label={t("Total switches")} value={formatMetric((outageAssessment ?? impactAssessment)!.switchCount)} />
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {pendingSimulationId
                    ? t("Loading all cabinets and summaries for the simulation…")
                    : t("The complete network will load before the simulation is calculated.")}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground" aria-label={t("Network cabinet summary")}>
        <SummaryItem label={t("Cabinets")} value={cabinets.length} />
        <SummaryItem label={t("Operational")} value={cabinets.filter((cabinet) => cabinet.status === "operational").length} tone="good" />
        <SummaryItem label={t("Need attention")} value={cabinets.filter((cabinet) => cabinet.status !== "operational").length} tone="warn" />
        <SummaryItem label={t("Matching cabinets")} value={filteredCabinets.length} />
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Tabs value={view} onValueChange={(value) => setView(value as typeof view)}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="map" className="gap-1.5"><MapPin className="size-3.5" />{t("Map")}</TabsTrigger>
            <TabsTrigger value="vertical" className="gap-1.5"><GitFork className="size-3.5" />{t("Vertical")}</TabsTrigger>
            <TabsTrigger value="radial" className="gap-1.5"><Network className="size-3.5" />{t("Spider")}</TabsTrigger>
            <TabsTrigger value="horizontal" className="gap-1.5"><GitFork className="size-3.5 rotate-90" />{t("Horizontal")}</TabsTrigger>
          </TabsList>
        </Tabs>
        {cabinetPages.status !== "Exhausted" && <span className="text-xs text-muted-foreground" role="status">{t("Loading cabinets… {count} loaded", { count: cabinets.length })}</span>}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={cabinetSearch} onFocus={() => setSearchOpen(true)}
            onChange={(event) => { setCabinetSearch(event.target.value); setSearchOpen(true); }}
            aria-label={t("Search cabinets")} placeholder={t("Search code, name, or zone…")}
            className="h-9 w-full ps-8 pe-8" />
          {cabinetSearch && <button type="button" onClick={() => { setCabinetSearch(""); setSearchOpen(false); }} aria-label={t("Clear search")} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>}
          {searchOpen && cabinetSearch.trim().length > 0 && (
            <div className="absolute inset-x-0 top-11 z-[1000] max-h-72 overflow-auto rounded-xl border bg-popover p-1 shadow-xl">
              {cabinets.filter((cabinet) => [cabinet.code, cabinet.name, cabinet.zone ?? "", cabinet.location ?? ""].some((value) => value.toLowerCase().includes(cabinetSearch.trim().toLowerCase()))).slice(0, 10).map((cabinet) => (
                <button key={cabinet._id} type="button" onClick={() => { setSelected(cabinet._id); setCabinetSearch(cabinet.code); setSearchOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-accent">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[cabinet.status] }} />
                  <span className="font-mono font-semibold">{cabinet.code}</span><span className="min-w-0 flex-1 truncate">{cabinet.name}</span><span className="text-xs text-muted-foreground">{cabinet.zone}</span>
                </button>
              ))}
              {cabinets.filter((cabinet) => [cabinet.code, cabinet.name, cabinet.zone ?? "", cabinet.location ?? ""].some((value) => value.toLowerCase().includes(cabinetSearch.trim().toLowerCase()))).length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{t("No cabinets match that search.")}</p>}
            </div>
          )}
        </div>
        <Select value={kindFilter} onValueChange={setKindFilter}>
          <SelectTrigger className="h-9 w-[155px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All kinds")}</SelectItem>
            <SelectItem value="electricity">{t("Electricity cabinets")}</SelectItem>
            <SelectItem value="tv">{t("TV cabinets")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={zoneFilter} onValueChange={setZoneFilter}>
          <SelectTrigger className="h-9 w-[155px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All zones")}</SelectItem>
            {zoneOptions.map((zone) => <SelectItem key={zone} value={zone}>{zone}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("Filter by cabinet status")}>
          {[["all", t("All")], ["operational", t("Operational")], ["maintenance", t("Maintenance")], ["offline", t("Offline")]].map(([value, label]) => (
            <Button key={value} size="sm" variant={statusFilter === value ? "secondary" : "ghost"} className="h-8 px-2.5" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>{label}</Button>
          ))}
        </div>
      </div>

      {view !== "map" ? (
        <div className="space-y-2">
          {cabinetPages.status !== "Exhausted" && <p className="text-xs text-muted-foreground" role="status" aria-live="polite">{t("Loading network cabinets… {count} loaded", { count: cabinets.length })}</p>}
          <NetworkTopologyExplorer
            cabinets={enrichedCabinets}
            filters={{ status: statusFilter, zone: zoneFilter, kind: kindFilter, search: searchTerm }}
            view={view}
            selectedId={selected}
            onSelect={setSelected}
            onOpenCabinet={(id) => navigate(`/app/cabinets/${id}`)}
          />
        </div>
      ) : (
        <>
          {/* ── Legend ── */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {(
              <>
                <span className="flex items-center gap-1.5">
                  <Tv className="size-3.5 text-sky-500" /> {t("TV symbol")}
                </span>
                <span className="flex items-center gap-1.5">
                  <Zap className="size-3.5 text-amber-500" /> {t("Electricity symbol")}
                </span>
                <span className="ml-2">{t("Icon color = status:")}</span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-3 rounded-full"
                    style={{ background: STATUS_COLORS.operational }}
                  />{" "}
                  {t("operational")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-3 rounded-full"
                    style={{ background: STATUS_COLORS.maintenance }}
                  />{" "}
                  {t("maintenance")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-3 rounded-full"
                    style={{ background: STATUS_COLORS.offline }}
                  />{" "}
                  {t("offline")}
                </span>
                <span className="ml-2 flex items-center gap-1.5">
                  <svg width="26" height="8" aria-hidden>
                    <line
                      x1="0"
                      y1="4"
                      x2="26"
                      y2="4"
                      stroke="#6366f1"
                      strokeWidth="2"
                      strokeDasharray="5 5"
                    />
                  </svg>
                  {t("feed: parent → child")}
                </span>
                <span className="flex items-center gap-1.5">
                  <svg width="26" height="8" aria-hidden>
                    <line
                      x1="0"
                      y1="4"
                      x2="26"
                      y2="4"
                      stroke="#f59e0b"
                      strokeWidth="2"
                      strokeDasharray="5 5"
                    />
                  </svg>
                  {t("degraded feed")}
                </span>
                {simulatedCabinetIds.size > 0 && (
                  <span className="flex items-center gap-1.5 text-destructive">
                    <span className="inline-block size-3 rounded-full border-2 border-dashed border-destructive bg-destructive/30" />
                    {t("Simulated off / no supply")}
                  </span>
                )}
              </>
            )}
          </div>

          <div className="relative">
            {/* Always mounted — the map effect targets this node via ref. */}
            <div
              ref={containerRef}
              id="cabinet-map"
              className="z-0 h-[440px] w-full overflow-hidden rounded-2xl border shadow-sm"
            />
            {cabinetPages.status !== "Exhausted" && (
              <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80 backdrop-blur-sm">
                <Card className="card-layered max-w-sm">
                  <CardContent className="flex items-center gap-3 p-4">
                    <Skeleton className="size-8 shrink-0 rounded-full" />
                    <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
                      {t("Loading all tenant cabinets… {count} loaded", { count: cabinets.length })}
                    </p>
                  </CardContent>
                </Card>
              </div>
            )}
            {cabinetPages.status === "Exhausted" && geo.length === 0 && (
                <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80 backdrop-blur-sm">
                  <Card className="card-layered max-w-md">
                    <CardContent className="flex flex-col items-center p-10 text-center">
                      <MapPin className="size-8 text-muted-foreground" />
                      <p className="mt-3 text-sm text-muted-foreground">
                        {view === "map"
                          ? t(
                              "No cabinets match the current filters, or none have GPS coordinates yet. Add latitude/longitude on the Cabinets page.",
                            )
                        : t("No cabinets have GPS coordinates yet.")}
                      </p>
                    </CardContent>
                  </Card>
                </div>
              )}
            {/* Selection card floats over the map so selecting never shifts the
              page layout (a shift would break double-clicks mid-interaction). */}
            {selected && cabinetById.get(selected) && (
              <div className="absolute bottom-4 left-4 right-4 z-[500] flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-background/95 px-4 py-3 shadow-lg backdrop-blur sm:right-auto">
                <div className="flex min-w-0 items-center gap-3">
                  <LocateFixed className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {cabinetById.get(selected)!.name}{" "}
                      <span className="font-mono text-xs text-muted-foreground">
                        ({cabinetById.get(selected)!.code})
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {cabinetById.get(selected)!.location}
                      {cabinetById.get(selected)!.zone
                        ? ` · ${cabinetById.get(selected)!.zone}`
                        : ""}
                    </p>
                    {(() => {
                      return (
                        <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground" title={t("Switch rating total and linked customers for this cabinet.")}>
                          <span className="inline-flex items-center gap-1"><Gauge className="size-3" />{formatMetric(selectedCabinetSummary?.amperage, " A")}</span>
                          <span>{formatMetric(selectedCabinetSummary?.switchCount)} {t("switches")}</span>
                          <span className="inline-flex items-center gap-1"><UsersRound className="size-3" />{formatMetric(selectedCabinetSummary?.customerCount)} {t("Clients").toLowerCase()}</span>
                        </p>
                      );
                    })()}
                  </div>
                  <Badge
                    className={`shrink-0 border-0 ${CABINET_STATUS_STYLE[cabinetById.get(selected)!.status]}`}
                  >
                    {t(cabinetById.get(selected)!.status)}
                  </Badge>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => navigate(`/app/cabinets/${selected}`)}
                  >
                    <ArrowUpRight className="mr-1 size-3.5" />{" "}
                    {t("Open details")}
                  </Button>
                  <Button
                    size="sm"
                    variant={effectiveSimulatedCabinetIds.has(selected!) ? "outline" : "destructive"}
                    disabled={pendingSimulationId !== null && !completeNetworkLoaded}
                    onClick={toggleSelectedSimulation}
                    aria-label={effectiveSimulatedCabinetIds.has(selected!)
                      ? t("Restore simulated outage for {code}", { code: cabinetById.get(selected)!.code })
                      : t("Simulate {code} off", { code: cabinetById.get(selected)!.code })}
                  >
                    {pendingSimulationId === selected && !completeNetworkLoaded
                      ? t("Loading network…")
                      : effectiveSimulatedCabinetIds.has(selected!)
                        ? t("Restore cabinet")
                        : t("Simulate off")}
                  </Button>
                  {effectiveSimulatedCabinetIds.size > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSimulatedCabinetIds(new Set());
                        setPendingSimulationId(null);
                      }}
                    >
                      {t("Clear simulations")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelected(null)}
                  >
                    {t("Clear")}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* ── Missing GPS ── */}
          <Card className="card-layered">
            <CardContent className="p-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                <MapPin className="size-4 text-amber-500" />{" "}
                {t("Missing GPS")} ({missing.length})
              </p>
              {missing.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("Every cabinet in this filter is mapped.")}
                </p>
              ) : (
                <div className="grid max-h-56 grid-cols-1 gap-2 overflow-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
                  {missing.map((c) => (
                    <Link
                      key={c._id}
                      to={`/app/cabinets/${c._id}`}
                      className="flex min-w-0 items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm transition-colors hover:bg-accent/50"
                    >
                      <Radio className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium">{c.code}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {t("add coordinates")}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function ImpactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-24">
      <p className="text-muted-foreground">{label}</p>
      <p className="font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function SummaryItem({ label, value, tone = "neutral" }: { label: string; value: number; tone?: "neutral" | "good" | "warn" }) {
  const valueClass = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-foreground";
  return <span className="inline-flex items-baseline gap-1.5"><strong className={`font-semibold tabular-nums ${valueClass}`}>{value.toLocaleString()}</strong><span>{label}</span></span>;
}
