import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { assessCabinetImpact, assessCabinetOutage } from "@/lib/cabinet-impact";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import {
  DEFAULT_NETWORK_MAP_CENTER,
  NETWORK_MAP_TILE_URL,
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
  Gauge,
  UsersRound,
  AlertTriangle,
  Search,
  X,
  Maximize,
  Minimize,
  ChevronDown,
} from "lucide-react";

import {
  STATUS_COLORS,
  cabinetPinIcon,
  type Cabinet,
} from "./network-map/network-map-types";
import { ImpactMetric, SummaryItem } from "./network-map/network-map-summary";

export default function NetworkMap() {
  const { t } = useLanguage();
  const cabinetPages = usePaginatedQuery(
    api.cabinets.topologyPage,
    {},
    { initialNumItems: 50 },
  );
  const cabinets = cabinetPages.results;
  const cabinetPageStatus = cabinetPages.status;
  const cabinetPagesLoaded = cabinetPageStatus === "Exhausted";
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

  // Mobile: the simulate/impact section stays collapsed until asked for.
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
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
  const [pendingSimulationId, setPendingSimulationId] = useState<string | null>(
    null,
  );
  // Both map views need the complete tenant topology so filters, connections,
  // impact estimates, and map pins never silently represent only page one.
  useEffect(() => {
    if (cabinetPageStatus === "CanLoadMore") {
      loadMoreCabinets(50);
    }
  }, [cabinetPageStatus, loadMoreCabinets]);
  const navigate = useNavigate();
  const { key: locationKey } = useLocation();
  const [searchParams] = useSearchParams();
  const requestedCabinetId = searchParams.get("cabinet");
  const focusedLocation = useRef<string | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<
    Map<string, { marker: L.Marker; kind: string; status: string }>
  >(new Map());
  const flowLinesRef = useRef<
    Array<{
      line: L.Polyline;
      fromId: string;
      toId: string;
      degraded: boolean;
    }>
  >([]);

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
      (topologyStatsResults.length < cabinets.length ||
        cabinetPageStatus === "Exhausted")
    ) {
      const missingSummaries = cabinets.length - topologyStatsResults.length;
      loadMoreTopologyStats(
        missingSummaries > 0 ? Math.min(8, missingSummaries) : 8,
      );
    }
  }, [
    cabinets.length,
    cabinetPageStatus,
    topologyStatsStatus,
    topologyStatsResults.length,
    loadMoreTopologyStats,
    pendingSimulationId,
  ]);

  const impactInputs = useMemo(
    () =>
      cabinets.map((cabinet) => ({
        id: cabinet._id,
        parentId: cabinet.parentCabinetId,
        amperage: topologyStatsById.get(cabinet._id)?.amperage,
        internetCount: topologyStatsById.get(cabinet._id)?.internetCount,
        switchCount: topologyStatsById.get(cabinet._id)?.switchCount,
        customerCount: topologyStatsById.get(cabinet._id)?.customerCount,
      })),
    [cabinets, topologyStatsById],
  );

  const impactAssessment = useMemo(
    () => (selected ? assessCabinetImpact(impactInputs, selected) : null),
    [impactInputs, selected],
  );

  const completeNetworkLoaded =
    cabinetPages.status === "Exhausted" && topologyStatsStatus === "Exhausted";

  const effectiveSimulatedCabinetIds = useMemo(() => {
    const ids = new Set(simulatedCabinetIds);
    if (pendingSimulationId && completeNetworkLoaded)
      ids.add(pendingSimulationId);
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
    if (
      topologyStatsStatus === "LoadingFirstPage" ||
      topologyStatsStatus === "LoadingMore"
    )
      return;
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
    if (cabinetPages.status === "Exhausted") {
      return filteredCabinets
        .filter(
          (c) =>
            c.gpsLat != null &&
            c.gpsLng != null &&
            isValidMapCoordinate(c.gpsLat, c.gpsLng),
        )
        .map((c) => ({ id: c._id, lat: c.gpsLat!, lng: c.gpsLng! }));
    }
    return [];
  }, [cabinetPages.status, filteredCabinets]);

  const missing = useMemo(
    () =>
      filteredCabinets.filter(
        (c) =>
          c.gpsLat == null ||
          c.gpsLng == null ||
          !isValidMapCoordinate(c.gpsLat, c.gpsLng),
      ),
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
      if (
        !parent ||
        parent.gpsLat == null ||
        parent.gpsLng == null ||
        !isValidMapCoordinate(parent.gpsLat, parent.gpsLng)
      )
        continue;
      if (
        c.gpsLat == null ||
        c.gpsLng == null ||
        !isValidMapCoordinate(c.gpsLat, c.gpsLng)
      )
        continue;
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
    if (
      map &&
      cab?.gpsLat != null &&
      cab.gpsLng != null &&
      isValidMapCoordinate(cab.gpsLat, cab.gpsLng)
    ) {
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
    if (!container) return;
    let map: L.Map;
    try {
      map = L.map(container, { scrollWheelZoom: true });
    } catch {
      return; // container already initialized (StrictMode remount edge)
    }
    mapRef.current = map;
    map.setView(
      [DEFAULT_NETWORK_MAP_CENTER.lat, DEFAULT_NETWORK_MAP_CENTER.lng],
      12,
    );
    const streets = L.tileLayer(NETWORK_MAP_TILE_URL, {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    });
    const satellite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Tiles &copy; Esri", maxZoom: 19 },
    );
    const terrain = L.tileLayer(
      "https://tile.opentopomap.org/{z}/{x}/{y}.png",
      {
        attribution: "&copy; OpenTopoMap, OpenStreetMap contributors",
        maxZoom: 17,
      },
    );
    streets.addTo(map);
    L.control
      .layers(
        { Street: streets, Satellite: satellite, Terrain: terrain },
        undefined,
        { position: "topright" },
      )
      .addTo(map);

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
      const impacted =
        simulatedAffectedIds.has(e.from._id) ||
        simulatedAffectedIds.has(e.to._id);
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

    {
      for (const c of filteredCabinets) {
        if (
          c.gpsLat == null ||
          c.gpsLng == null ||
          !isValidMapCoordinate(c.gpsLat, c.gpsLng)
        )
          continue;
        const marker = L.marker([c.gpsLat, c.gpsLng], {
          icon: cabinetPinIcon(
            c.kind,
            c.status,
            selectedRef.current === c._id,
            simulatedAffectedIds.has(c._id)
              ? effectiveSimulatedCabinetIds.has(c._id)
                ? "tripped"
                : "no-supply"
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
      // Wait until topology paging is finished so a later page cannot reset the initial focus.
      if (
        requestedCabinetId &&
        cabinetPagesLoaded &&
        focusedLocation.current !== locationKey
      ) {
        const entry = markerRegistry.get(requestedCabinetId);
        if (entry) {
          focusedLocation.current = locationKey;
          setSelected(requestedCabinetId);
          map.setView(entry.marker.getLatLng(), 16, { animate: false });
          return;
        }
      }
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
    filteredCabinets,
    cabinetById,
    flowEdges,
    cabinetPagesLoaded,
    locationKey,
    requestedCabinetId,
  ]);

  // Selection highlight: re-icon the affected markers without rebuilding the
  // whole map (click-to-locate must never reinitialize Leaflet).
  useEffect(() => {
    for (const [id, entry] of markersRef.current) {
      const isSel = id === selected;
      const simulated = simulatedAffectedIds.has(id)
        ? effectiveSimulatedCabinetIds.has(id)
          ? "tripped"
          : "no-supply"
        : undefined;
      entry.marker.setIcon(
        cabinetPinIcon(entry.kind, entry.status, isSel, simulated),
      );
    }
  }, [selected, simulatedAffectedIds, effectiveSimulatedCabinetIds]);

  useEffect(() => {
    for (const { line, fromId, toId, degraded } of flowLinesRef.current) {
      const impacted =
        simulatedAffectedIds.has(fromId) || simulatedAffectedIds.has(toId);
      line.setStyle({
        color: impacted ? "#ef4444" : degraded ? "#f59e0b" : "#6366f1",
        weight: impacted ? 3 : degraded ? 2 : 2.5,
        opacity: impacted ? 0.9 : degraded ? 0.55 : 0.75,
        dashArray: impacted ? "7 6" : "6 8",
      });
    }
  }, [simulatedAffectedIds]);

  const [maximized, setMaximized] = useState(false);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() =>
      mapRef.current?.invalidateSize({ pan: false }),
    );
    if (!maximized) return () => window.cancelAnimationFrame(frame);
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    const exitOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setMaximized(false);
      fullscreenButton.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", exitOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      root.style.overflow = previousOverflow;
      window.removeEventListener("keydown", exitOnEscape);
    };
  }, [maximized]);

  const toggleSelectedSimulation = () => {
    if (!selectedCabinet || (pendingSimulationId && !completeNetworkLoaded))
      return;
    const next = new Set(effectiveSimulatedCabinetIds);
    if (next.has(selectedCabinet._id)) {
      next.delete(selectedCabinet._id);
      setSimulatedCabinetIds(next);
      if (pendingSimulationId === selectedCabinet._id)
        setPendingSimulationId(null);
      return;
    }
    next.add(selectedCabinet._id);
    setSimulatedCabinetIds(next);
    setPendingSimulationId(null);
  };

  const matchingSearch = cabinets.filter((cabinet) =>
    [
      cabinet.code,
      cabinet.name,
      cabinet.zone ?? "",
      cabinet.location ?? "",
    ].some((value) =>
      value.toLowerCase().includes(cabinetSearch.trim().toLowerCase()),
    ),
  );
  const selectedMapCabinet = selected ? cabinetById.get(selected) : undefined;
  const impact = outageAssessment ?? impactAssessment ?? null;
  const simulating = effectiveSimulatedCabinetIds.size > 0;

  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-3",
        maximized
          ? "fixed inset-0 z-50 overflow-auto bg-background p-3"
          : "h-[calc(100dvh-7.5rem)] min-h-[520px]",
      )}
      data-maximized={maximized}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Navigation className="size-5 text-primary" /> {t("Network map")}
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("View cabinet locations and recorded feed paths on the map.")}{" "}
            {t("Click a pin to locate it · double-click to open details.")}
          </p>
        </div>
        <div
          className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
          aria-label={t("Network cabinet summary")}
        >
          <SummaryItem label={t("Cabinets")} value={cabinets.length} />
          <SummaryItem
            label={t("Operational")}
            value={
              cabinets.filter((cabinet) => cabinet.status === "operational")
                .length
            }
            tone="good"
          />
          <SummaryItem
            label={t("Need attention")}
            value={
              cabinets.filter((cabinet) => cabinet.status !== "operational")
                .length
            }
            tone="warn"
          />
          <SummaryItem
            label={t("Matching cabinets")}
            value={filteredCabinets.length}
          />
          <Button asChild variant="outline" size="sm">
            <Link to="/app/map/diagram">{t("Network diagram")}</Link>
          </Button>
          <Button
            ref={fullscreenButton}
            variant="outline"
            size="sm"
            onClick={() => setMaximized(!maximized)}
          >
            {maximized ? <Minimize /> : <Maximize />}
            {t(maximized ? "Exit full screen" : "Full screen")}
          </Button>
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={cabinetSearch}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => {
              setCabinetSearch(event.target.value);
              setSearchOpen(true);
            }}
            aria-label={t("Search cabinets")}
            placeholder={t("Search code, name, or zone…")}
            className="h-9 w-full ps-8 pe-8"
          />
          {cabinetSearch && (
            <button
              type="button"
              onClick={() => {
                setCabinetSearch("");
                setSearchOpen(false);
              }}
              aria-label={t("Clear search")}
              className="absolute end-2 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
          {searchOpen && cabinetSearch.trim().length > 0 && (
            <div className="absolute inset-x-0 top-11 z-[1000] max-h-72 overflow-auto rounded-xl border bg-popover p-1 shadow-xl">
              {matchingSearch.slice(0, 10).map((cabinet) => (
                <button
                  key={cabinet._id}
                  type="button"
                  onClick={() => {
                    selectCabinet(cabinet._id);
                    setCabinetSearch(cabinet.code);
                    setSearchOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-accent"
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: STATUS_COLORS[cabinet.status] }}
                  />
                  <span className="font-mono font-semibold">
                    {cabinet.code}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {cabinet.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {cabinet.zone}
                  </span>
                </button>
              ))}
              {matchingSearch.length === 0 && (
                <p className="px-3 py-4 text-sm text-muted-foreground">
                  {t("No cabinets match that search.")}
                </p>
              )}
            </div>
          )}
        </div>
        <Select value={kindFilter} onValueChange={setKindFilter}>
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All kinds")}</SelectItem>
            <SelectItem value="electricity">
              {t("Electricity cabinets")}
            </SelectItem>
            <SelectItem value="internet">{t("Internet cabinets")}</SelectItem>
            <SelectItem value="tv">{t("TV cabinets")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={zoneFilter} onValueChange={setZoneFilter}>
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All zones")}</SelectItem>
            {zoneOptions.map((zone) => (
              <SelectItem key={zone} value={zone}>
                {zone}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label={t("Filter by cabinet status")}
        >
          {[
            ["all", t("All")],
            ["operational", t("Operational")],
            ["maintenance", t("Maintenance")],
            ["offline", t("Offline")],
          ].map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={statusFilter === value ? "secondary" : "ghost"}
              className="h-8 px-2.5"
              aria-pressed={statusFilter === value}
              onClick={() => setStatusFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className="relative min-h-[26rem] flex-1 sm:min-h-0">
        {/* Always mounted — the map effect targets this node via ref. */}
        <div
          ref={containerRef}
          id="cabinet-map"
          className="absolute inset-0 z-0 overflow-hidden rounded-2xl border shadow-sm"
        />

        {/* Legend: compact, tucked in the top-left corner over the map. */}
        <div className="absolute start-14 top-3 z-[450] hidden max-w-[calc(100%-15rem)] flex-wrap sm:flex items-center gap-x-3 gap-y-1 rounded-lg border bg-background/95 px-2.5 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur">
          <span className="flex items-center gap-1">
            <Tv className="size-3.5 text-sky-500" />
            {t("TV symbol")}
          </span>
          <span className="flex items-center gap-1">
            <Zap className="size-3.5 text-amber-500" />
            {t("Electricity symbol")}
          </span>
          {(["operational", "maintenance", "offline"] as const).map(
            (status) => (
              <span key={status} className="flex items-center gap-1">
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ background: STATUS_COLORS[status] }}
                />
                {t(status)}
              </span>
            ),
          )}
          <span className="flex items-center gap-1">
            <svg width="22" height="8" aria-hidden>
              <line
                x1="0"
                y1="4"
                x2="22"
                y2="4"
                stroke="#6366f1"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
            </svg>
            {t("feed: parent → child")}
          </span>
          <span className="flex items-center gap-1">
            <svg width="22" height="8" aria-hidden>
              <line
                x1="0"
                y1="4"
                x2="22"
                y2="4"
                stroke="#f59e0b"
                strokeWidth="2"
                strokeDasharray="5 5"
              />
            </svg>
            {t("degraded feed")}
          </span>
          {simulating && (
            <span className="flex items-center gap-1 text-destructive">
              <span className="inline-block size-2.5 rounded-full border-2 border-dashed border-destructive bg-destructive/30" />
              {t("Simulated off / no supply")}
            </span>
          )}
        </div>

        {/* Missing GPS: a popover instead of a block that pushed the page down. */}
        <div className="absolute end-3 bottom-8 z-[450]">
          <Popover>
            <PopoverTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-8 bg-background/95 shadow-sm backdrop-blur"
              >
                <MapPin className="size-3.5 text-amber-500" />{" "}
                {t("Missing GPS")} ({missing.length})
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="end"
              className="z-[1000] w-80 p-2"
            >
              {missing.length === 0 ? (
                <p className="p-2 text-sm text-muted-foreground">
                  {t("Every cabinet in this filter is mapped.")}
                </p>
              ) : (
                <div className="grid max-h-64 gap-1 overflow-auto">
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
            </PopoverContent>
          </Popover>
        </div>

        {cabinetPages.status !== "Exhausted" && (
          <div className="absolute inset-0 z-[400] flex items-center justify-center rounded-2xl bg-background/80 backdrop-blur-sm">
            <Card className="card-layered max-w-sm">
              <CardContent className="flex items-center gap-3 p-4">
                <Skeleton className="size-8 shrink-0 rounded-full" />
                <p
                  className="text-sm text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {t("Loading all tenant cabinets… {count} loaded", {
                    count: cabinets.length,
                  })}
                </p>
              </CardContent>
            </Card>
          </div>
        )}
        {cabinetPages.status === "Exhausted" && geo.length === 0 && (
          <div className="absolute inset-0 z-[400] flex items-center justify-center rounded-2xl bg-background/80 backdrop-blur-sm">
            <Card className="card-layered max-w-md">
              <CardContent className="flex flex-col items-center p-10 text-center">
                <MapPin className="size-8 text-muted-foreground" />
                <p className="mt-3 text-sm text-muted-foreground">
                  {t(
                    "No cabinets match the current filters, or none have GPS coordinates yet. Add latitude/longitude on the Cabinets page.",
                  )}
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Selection + impact float over the map so selecting never shifts the
            page layout (a shift would break double-clicks mid-interaction). */}
        {selectedMapCabinet && (
          <div className="absolute inset-x-2 bottom-2 z-[500] flex max-h-[75%] max-w-3xl flex-col gap-2 overflow-y-auto overscroll-contain rounded-xl sm:inset-x-3 sm:bottom-3 border border-primary/30 bg-background/95 p-3 shadow-lg backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <LocateFixed className="size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {selectedMapCabinet.name}{" "}
                    <span className="font-mono text-xs text-muted-foreground">
                      ({selectedMapCabinet.code})
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {selectedMapCabinet.location}
                    {selectedMapCabinet.zone
                      ? ` · ${selectedMapCabinet.zone}`
                      : ""}
                  </p>
                </div>
                <Badge
                  className={`shrink-0 border-0 ${CABINET_STATUS_STYLE[selectedMapCabinet.status]}`}
                >
                  {t(selectedMapCabinet.status)}
                </Badge>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5 max-sm:w-full max-sm:shrink">
                <Button
                  size="sm"
                  onClick={() =>
                    navigate(`/app/cabinets/${selectedMapCabinet._id}`)
                  }
                >
                  <ArrowUpRight className="mr-1 size-3.5" /> {t("Open details")}
                </Button>
                <Button
                  size="sm"
                  className={mobileDetailsOpen ? undefined : "max-sm:hidden"}
                  variant={
                    effectiveSimulatedCabinetIds.has(selectedMapCabinet._id)
                      ? "outline"
                      : "destructive"
                  }
                  disabled={
                    pendingSimulationId !== null && !completeNetworkLoaded
                  }
                  onClick={toggleSelectedSimulation}
                  aria-label={
                    effectiveSimulatedCabinetIds.has(selectedMapCabinet._id)
                      ? t("Restore simulated outage for {code}", {
                          code: selectedMapCabinet.code,
                        })
                      : t("Simulate {code} off", {
                          code: selectedMapCabinet.code,
                        })
                  }
                >
                  {pendingSimulationId === selectedMapCabinet._id &&
                  !completeNetworkLoaded
                    ? t("Loading network…")
                    : effectiveSimulatedCabinetIds.has(selectedMapCabinet._id)
                      ? t("Restore cabinet")
                      : t("Simulate off")}
                </Button>
                {simulating && (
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
                  className="sm:hidden"
                  aria-expanded={mobileDetailsOpen}
                  aria-label={t("Simulation and impact")}
                  onClick={() => setMobileDetailsOpen((open) => !open)}
                >
                  <ChevronDown
                    className={`size-4 transition-transform ${mobileDetailsOpen ? "rotate-180" : ""}`}
                  />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(null)}
                >
                  {t("Clear")}
                </Button>
              </div>
            </div>
            <div
              className={`flex flex-wrap items-start gap-x-6 gap-y-2 border-t pt-2 text-xs max-sm:flex-col max-sm:items-stretch ${mobileDetailsOpen ? "" : "max-sm:hidden"}`}
              aria-live="polite"
            >
              <div
                className="flex items-center gap-3 text-muted-foreground"
                title={t(
                  "Switch rating total and linked customers for this cabinet.",
                )}
              >
                <span className="inline-flex items-center gap-1">
                  <Gauge className="size-3" />
                  {formatMetric(selectedCabinetSummary?.amperage, " A")}
                </span>
                <span>
                  {formatMetric(
                    selectedCabinet?.kind === "internet"
                      ? selectedCabinetSummary?.internetCount
                      : selectedCabinetSummary?.switchCount,
                  )}{" "}
                  {selectedCabinet?.kind === "internet"
                    ? t("Internet cables")
                    : t("switches")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <UsersRound className="size-3" />
                  {formatMetric(selectedCabinetSummary?.customerCount)}{" "}
                  {t("Clients").toLowerCase()}
                </span>
              </div>
              {completeNetworkLoaded && impact ? (
                <div
                  className="grid min-w-0 flex-1 grid-cols-2 items-start gap-x-5 gap-y-1 sm:flex sm:flex-wrap"
                  aria-label={
                    simulating
                      ? t("Simulated impact totals")
                      : t("Potential impact totals")
                  }
                >
                  <span
                    className={`col-span-2 inline-flex items-center gap-1 font-medium ${simulating ? "text-destructive" : "text-amber-700 dark:text-amber-300"}`}
                    title={
                      t(
                        "Estimate follows this cabinet's recorded downstream links. It does not represent live supply.",
                      ) +
                      " " +
                      t(
                        "Customer links are summed per cabinet and can repeat across cabinets.",
                      )
                    }
                  >
                    <AlertTriangle className="size-3.5" />
                    {simulating
                      ? t("Simulated impact totals")
                      : t("Potential impact totals")}
                  </span>
                  <ImpactMetric
                    label={t("Total rated amperage")}
                    value={formatMetric(impact.amperage, " A")}
                  />
                  <ImpactMetric
                    label={t("Linked customers")}
                    value={formatMetric(impact.customerCount)}
                  />
                  <ImpactMetric
                    label={t("Total cabinets")}
                    value={formatMetric(impact.affectedCabinetCount)}
                  />
                  <ImpactMetric
                    label={t("Total switches")}
                    value={formatMetric(impact.switchCount)}
                  />
                </div>
              ) : (
                <p className="text-muted-foreground" role="status">
                  {pendingSimulationId
                    ? t(
                        "Loading all cabinets and summaries for the simulation…",
                      )
                    : t(
                        "The complete network will load before the simulation is calculated.",
                      )}
                </p>
              )}
            </div>
            {simulating && (
              <p
                className="text-xs font-medium text-destructive"
                role="status"
                aria-live="polite"
              >
                {t("{count} cabinets simulated off", {
                  count: effectiveSimulatedCabinetIds.size,
                })}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
