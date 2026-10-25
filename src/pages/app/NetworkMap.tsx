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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CabinetTree } from "@/components/CabinetTree";
import { CabinetNetworkSheet } from "@/components/CabinetNetworkSheet";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import { parseSwitchTypeLabel, switchTypeLabels } from "@/lib/switch-types";
import {
  Cable,
  MapPin,
  Navigation,
  Radio,
  Tv,
  Zap,
  Boxes,
  LocateFixed,
  ArrowUpRight,
  GitFork,
} from "lucide-react";

type Cabinet = FunctionReturnType<
  typeof api.cabinets.topologyPage
>["page"][number];

const KIND_COLORS: Record<string, string> = {
  tv: "#0ea5e9", // sky
  electricity: "#f59e0b", // amber
};

const STATUS_COLORS: Record<string, string> = {
  operational: "#10b981", // emerald
  maintenance: "#f59e0b", // amber
  offline: "#f43f5e", // rose
};

// Switch-type pin colors (shared by pins, legend, and list badges).
// Common capacities get stable colors; anything else (custom catalog types)
// rotates through the same palette deterministically.
const TYPE_PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#8b5cf6",
  "#14b8a6",
  "#ec4899",
];
function typeColor(type: string): string {
  const parsed = parseSwitchTypeLabel(type);
  if (parsed) {
    const mono = [5, 10, 15, 20];
    const idx =
      parsed.kind === "mono"
        ? mono.indexOf(parsed.capacity)
        : 4 + (parsed.capacity % 3);
    if (idx >= 0) return TYPE_PALETTE[idx];
  }
  // Stable fallback: hash the label into the palette.
  let h = 0;
  for (let i = 0; i < type.length; i++) h = (h * 31 + type.charCodeAt(i)) >>> 0;
  return TYPE_PALETTE[h % TYPE_PALETTE.length];
}

function cabinetPinIcon(
  kind: string,
  status: string,
  selected = false,
): L.DivIcon {
  const ring = selected
    ? "#6366f1"
    : status === "offline"
      ? "#f43f5e"
      : status === "maintenance"
        ? "#f59e0b"
        : "rgba(0,0,0,0.18)";
  const glyph = kind === "tv" ? "▶" : "⚡";
  const size = selected ? 38 : 30;
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;
      background:${KIND_COLORS[kind] ?? "#6366f1"};
      border:3px solid ${ring};
      ${selected ? "box-shadow:0 0 0 6px rgba(99,102,241,.25),0 2px 6px rgba(0,0,0,.35);" : "box-shadow:0 2px 6px rgba(0,0,0,.35);"}
      transform:rotate(-45deg);
      display:flex;align-items:center;justify-content:center;
    "><span style="transform:rotate(45deg);color:#fff;font-size:12px;font-weight:700;line-height:1">${glyph}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -28],
  });
}

function switchPinIcon(type: string, selected = false): L.DivIcon {
  const color = typeColor(type);
  const size = selected ? 34 : 26;
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:50%;
      background:${color};
      border:2.5px solid rgba(255,255,255,.9);
      ${selected ? "box-shadow:0 0 0 6px rgba(99,102,241,.28),0 2px 6px rgba(0,0,0,.35);" : "box-shadow:0 2px 6px rgba(0,0,0,.35);"}
      display:flex;align-items:center;justify-content:center;
    "><span style="color:#fff;font-size:8.5px;font-weight:800;line-height:1">${type.replace("-3Φ", "")}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -14],
  });
}

export default function NetworkMap() {
  const { t } = useLanguage();
  const cabinetPages = usePaginatedQuery(
    api.cabinets.topologyPage,
    {},
    { initialNumItems: 50 },
  );
  const cablePages = usePaginatedQuery(
    api.network.tvCablePage,
    {},
    { initialNumItems: 50 },
  );
  const switchPages = usePaginatedQuery(
    api.network.switchPage,
    {},
    { initialNumItems: 50 },
  );
  const cabinets = cabinetPages.results;
  const cables = cablePages.results;
  const switches = switchPages.results;
  const settings = useQuery(api.settings.get, {});

  const [view, setView] = useState<"cabinets" | "switches" | "topology">(
    "cabinets",
  );
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  // Click-to-locate selection (NOT navigation — double-click opens details).
  const [selected, setSelected] = useState<string | null>(null);
  // Cabinet network sheet (topology click-through).
  const [sheetCabinetId, setSheetCabinetId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Per-cabinet count of non-functioning switches (suspended only; archived
  // = removed from service, not a fault) — drives tree alert icons.
  const downSwitchesByCabinet = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of switches ?? []) {
      if (s.status === "suspended") {
        m.set(s.cabinetId, (m.get(s.cabinetId) ?? 0) + 1);
      }
    }
    return m;
  }, [switches]);
  const treeCabinets = useMemo(
    () =>
      (cabinets ?? []).map((c) => ({
        ...c,
        alertSwitches: downSwitchesByCabinet.get(c._id) ?? 0,
      })),
    [cabinets, downSwitchesByCabinet],
  );
  const navigate = useNavigate();
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<
    Map<
      string,
      { marker: L.Marker; kind: string; status: string; type?: string }
    >
  >(new Map());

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

  // ── Filtering ──────────────────────────────────────────────────────────────
  const filteredCabinets = useMemo(
    () =>
      (cabinets ?? []).filter(
        (c) =>
          (kindFilter === "all" || c.kind === kindFilter) &&
          (zoneFilter === "all" || (c.zone ?? "") === zoneFilter),
      ),
    [cabinets, kindFilter, zoneFilter],
  );

  const filteredSwitches = useMemo(
    () =>
      (switches ?? []).filter((s) => {
        const cab = cabinetById.get(s.cabinetId);
        return (
          (typeFilter === "all" || s.type === typeFilter) &&
          (zoneFilter === "all" || (cab?.zone ?? "") === zoneFilter)
        );
      }),
    [switches, typeFilter, zoneFilter, cabinetById],
  );

  // Pins to render for the active view.
  const geo = useMemo(() => {
    if (view === "cabinets") {
      return filteredCabinets
        .filter((c) => c.gpsLat != null && c.gpsLng != null)
        .map((c) => ({ id: c._id, lat: c.gpsLat!, lng: c.gpsLng! }));
    }
    return filteredSwitches
      .map((s) => cabinetById.get(s.cabinetId))
      .filter((c): c is Cabinet => !!c && c.gpsLat != null && c.gpsLng != null)
      .map((c) => ({ id: c._id, lat: c.gpsLat!, lng: c.gpsLng! }));
  }, [view, filteredCabinets, filteredSwitches, cabinetById]);

  const missing = useMemo(
    () => filteredCabinets.filter((c) => c.gpsLat == null || c.gpsLng == null),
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
      if (!parent || parent.gpsLat == null || parent.gpsLng == null) continue;
      if (c.gpsLat == null || c.gpsLng == null) continue;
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
    if (map && cab?.gpsLat != null && cab.gpsLng != null) {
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
    if (!container || !geo.length) return;
    let map: L.Map;
    try {
      map = L.map(container, { scrollWheelZoom: true });
    } catch {
      return; // container already initialized (StrictMode remount edge)
    }
    mapRef.current = map;
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);

    const bounds = L.latLngBounds([]);

    // Flow lines first (under markers): parent cabinet feeds child cabinet.
    // Animated dashed stroke conveys direction of flow parent → child.
    for (const e of flowEdges) {
      const broken =
        e.to.status !== "operational" || e.from.status !== "operational";
      const line = L.polyline(
        [
          [e.from.gpsLat!, e.from.gpsLng!],
          [e.to.gpsLat!, e.to.gpsLng!],
        ],
        {
          color: broken ? "#f59e0b" : "#6366f1",
          weight: broken ? 2 : 2.5,
          opacity: broken ? 0.55 : 0.75,
          dashArray: "6 8",
          className: "cabinet-flow-line",
        },
      ).addTo(map);
      line.bindTooltip(
        `${e.from.code} → ${e.to.code}${broken ? ` ${t("(degraded feed)")}` : ""}`,
        { sticky: true },
      );
    }

    if (view === "cabinets") {
      for (const c of filteredCabinets) {
        if (c.gpsLat == null || c.gpsLng == null) continue;
        const marker = L.marker([c.gpsLat, c.gpsLng], {
          icon: cabinetPinIcon(c.kind, c.status, selectedRef.current === c._id),
        }).addTo(map);
        // Single click = locate/select; double click = open details.
        marker.on("click", () => selectCabinet(c._id));
        marker.on("dblclick", () => navigate(`/app/cabinets/${c._id}`));
        markerRegistry.set(c._id, {
          marker,
          kind: c.kind,
          status: c.status,
        });
        bounds.extend([c.gpsLat, c.gpsLng]);
      }
    } else {
      // Switches view: one pin per switch at its cabinet's GPS position.
      const visible = filteredSwitches.filter((s) => {
        const cab = cabinetById.get(s.cabinetId);
        return cab?.gpsLat != null && cab.gpsLng != null;
      });
      for (const s of visible) {
        const cab = cabinetById.get(s.cabinetId)!;
        const marker = L.marker([cab.gpsLat!, cab.gpsLng!], {
          icon: switchPinIcon(s.type, selectedRef.current === cab._id),
        }).addTo(map);
        // Locate the switch's cabinet; double-click opens it.
        marker.on("click", () => selectCabinet(cab._id));
        marker.on("dblclick", () => navigate(`/app/cabinets/${cab._id}`));
        markerRegistry.set(cab._id, {
          marker,
          kind: cab.kind,
          status: cab.status,
          type: s.type,
        });
        bounds.extend([cab.gpsLat!, cab.gpsLng!]);
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.25), { maxZoom: 16 });
    }
    return () => {
      map.remove();
      mapRef.current = null;
      markerRegistry.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    geo,
    view,
    filteredCabinets,
    filteredSwitches,
    cables,
    cabinetById,
    flowEdges,
  ]);

  // Selection highlight: re-icon the affected markers without rebuilding the
  // whole map (click-to-locate must never reinitialize Leaflet).
  useEffect(() => {
    for (const [id, entry] of markersRef.current) {
      const isSel = id === selected;
      if (view === "switches" && entry.type) {
        entry.marker.setIcon(switchPinIcon(entry.type, isSel));
      } else {
        entry.marker.setIcon(cabinetPinIcon(entry.kind, entry.status, isSel));
      }
    }
  }, [selected, view]);

  // Type filter options: the tenant's dynamic catalog, plus any other label
  // actually present on switches.
  const switchTypes = useMemo(() => {
    const fromCatalog = switchTypeLabels(settings?.switchTypes ?? []);
    const seen = new Set(fromCatalog);
    const extra: string[] = [];
    for (const s of switches ?? []) {
      if (!seen.has(s.type)) {
        seen.add(s.type);
        extra.push(s.type);
      }
    }
    return [...fromCatalog, ...extra];
  }, [settings?.switchTypes, switches]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Navigation className="size-6 text-primary" /> {t("Network map")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {view === "cabinets"
            ? t(
                "Every cabinet with GPS coordinates, color-coded by kind and status.",
              )
            : t(
                "Every switch plotted at its cabinet's location, color-coded by type.",
              )}{" "}
          {t("Click a pin to locate it · double-click to open details.")}
        </p>
      </div>

      {/* ── View toggle + filters ── */}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
          <TabsList>
            <TabsTrigger value="cabinets" className="gap-1.5">
              <Boxes className="size-3.5" /> {t("Cabinets")}
            </TabsTrigger>
            <TabsTrigger value="switches" className="gap-1.5">
              <Zap className="size-3.5" /> {t("Switches")}
            </TabsTrigger>
            <TabsTrigger value="topology" className="gap-1.5">
              <GitFork className="size-3.5" /> {t("Topology")}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {view === "cabinets" ? (
          <Select value={kindFilter} onValueChange={setKindFilter}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All kinds")}</SelectItem>
              <SelectItem value="tv">{t("TV cabinets")}</SelectItem>
              <SelectItem value="electricity">
                {t("Electricity cabinets")}
              </SelectItem>
            </SelectContent>
          </Select>
        ) : view === "switches" ? (
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All types")}</SelectItem>
              {switchTypes.map((ty) => (
                <SelectItem key={ty} value={ty}>
                  {ty}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <Select value={zoneFilter} onValueChange={setZoneFilter}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("All zones")}</SelectItem>
            {zoneOptions.map((z) => (
              <SelectItem key={z} value={z}>
                {z}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {view !== "topology" && (
          <span className="text-xs text-muted-foreground">
            {view === "cabinets"
              ? t("{count} cabinets loaded", { count: filteredCabinets.length })
              : t("{count} switches loaded", {
                  count: filteredSwitches.length,
                })}
          </span>
        )}
        {(view === "cabinets" || view === "topology") &&
          cabinetPages.status !== "LoadingFirstPage" && (
            <>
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
            </>
          )}
        {view === "topology" && cablePages.status !== "LoadingFirstPage" && (
          <>
            <CursorPaginationSummary
              recordCount={cablePages.results.length}
              pageSize={50}
              hasMore={cablePages.status !== "Exhausted"}
              label={t("TV cables")}
            />
            {(cablePages.status === "CanLoadMore" ||
              cablePages.status === "LoadingMore") && (
              <CursorNextButton
                size="sm"
                loading={cablePages.status === "LoadingMore"}
                onClick={() => cablePages.loadMore(50)}
              />
            )}
          </>
        )}
        {(view === "switches" || view === "topology") &&
          switchPages.status !== "LoadingFirstPage" && (
            <>
              <CursorPaginationSummary
                recordCount={switchPages.results.length}
                pageSize={50}
                hasMore={switchPages.status !== "Exhausted"}
                label={t("Switches")}
              />
              {(switchPages.status === "CanLoadMore" ||
                switchPages.status === "LoadingMore") && (
                <CursorNextButton
                  size="sm"
                  loading={switchPages.status === "LoadingMore"}
                  onClick={() => switchPages.loadMore(50)}
                />
              )}
            </>
          )}
        {!(
          cabinetPages.status === "Exhausted" &&
          switchPages.status === "Exhausted" &&
          cablePages.status === "Exhausted"
        ) && (
          <span className="text-xs text-muted-foreground">
            {t(
              "Map and tree data are limited to the loaded pages until more are loaded.",
            )}
          </span>
        )}
      </div>

      {view === "topology" ? (
        <Card className="card-layered rounded-2xl">
          <CardContent className="p-4">
            <CabinetTree
              cabinets={treeCabinets}
              onCabinetClick={(id) => {
                setSheetCabinetId(id);
                setSheetOpen(true);
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* ── Legend ── */}
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {view === "cabinets" ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-3 rounded-full"
                    style={{ background: KIND_COLORS.tv }}
                  />{" "}
                  {t("TV cabinet")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-3 rounded-full"
                    style={{ background: KIND_COLORS.electricity }}
                  />{" "}
                  {t("Electricity cabinet")}
                </span>
                <span className="ml-2">{t("Ring color = status:")}</span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{
                      boxShadow: `0 0 0 2px ${STATUS_COLORS.operational}`,
                    }}
                  />{" "}
                  {t("operational")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{
                      boxShadow: `0 0 0 2px ${STATUS_COLORS.maintenance}`,
                    }}
                  />{" "}
                  {t("maintenance")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{ boxShadow: `0 0 0 2px ${STATUS_COLORS.offline}` }}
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
              </>
            ) : (
              <>
                {switchTypes.map((ty) => (
                  <span key={ty} className="flex items-center gap-1.5">
                    <span
                      className="inline-block size-3 rounded-full"
                      style={{ background: typeColor(ty) }}
                    />{" "}
                    {ty}
                  </span>
                ))}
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
            {(cabinetPages.status === "LoadingFirstPage" ||
              switchPages.status === "LoadingFirstPage") && (
              <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80 backdrop-blur-sm">
                <Skeleton className="h-full w-full rounded-2xl" />
              </div>
            )}
            {cabinetPages.status !== "LoadingFirstPage" &&
              switchPages.status !== "LoadingFirstPage" &&
              geo.length === 0 && (
                <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80 backdrop-blur-sm">
                  <Card className="card-layered max-w-md">
                    <CardContent className="flex flex-col items-center p-10 text-center">
                      <MapPin className="size-8 text-muted-foreground" />
                      <p className="mt-3 text-sm text-muted-foreground">
                        {view === "cabinets"
                          ? t(
                              "No cabinets match the current filters, or none have GPS coordinates yet. Add latitude/longitude on the Cabinets page.",
                            )
                          : t(
                              "No switches match the current filters, or their cabinets have no GPS coordinates yet.",
                            )}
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
                    variant="ghost"
                    onClick={() => setSelected(null)}
                  >
                    {t("Clear")}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Topology click-through sheet lives outside the map container */}
          <CabinetNetworkSheet
            cabinetId={sheetCabinetId}
            open={sheetOpen}
            onOpenChange={(o) => {
              setSheetOpen(o);
              if (!o) setSheetCabinetId(null);
            }}
          />

          {/* ── Lists ── */}
          {view === "switches" ? (
            <Card className="card-layered">
              <CardContent className="p-4">
                <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                  <Zap className="size-4 text-primary" />
                  {t("Switches")} ({filteredSwitches.length})
                </p>
                <div className="grid max-h-72 grid-cols-1 gap-2 overflow-auto pr-1 sm:grid-cols-2">
                  {filteredSwitches.map((s) => {
                    const cab = cabinetById.get(s.cabinetId);
                    const isSel = selected === cab?._id;
                    return (
                      <button
                        key={s._id}
                        type="button"
                        onClick={() => cab && selectCabinet(cab._id)}
                        onDoubleClick={() =>
                          cab && navigate(`/app/cabinets/${cab._id}`)
                        }
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent/50 ${
                          isSel ? "border-primary bg-primary/5" : ""
                        }`}
                        title={t(
                          "Click to locate on map · double-click to open details",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="inline-block size-2.5 shrink-0 rounded-full"
                            style={{ background: typeColor(s.type) }}
                          />
                          <span className="truncate font-mono text-xs font-medium">
                            {s.code}
                          </span>
                          <Badge
                            variant="secondary"
                            className="shrink-0 border-0 text-[10px]"
                          >
                            {s.type}
                          </Badge>
                          <span className="truncate text-xs text-muted-foreground">
                            {s.clientName} · {cab?.code ?? "—"}
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {cab?.zone ?? t("no zone")}
                        </span>
                      </button>
                    );
                  })}
                  {filteredSwitches.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      {t("No switches match the filters.")}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              <Card className="card-layered md:col-span-2">
                <CardContent className="p-4">
                  <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                    <Boxes className="size-4 text-primary" />
                    {t("Cabinets")} ({filteredCabinets.length})
                  </p>
                  <div className="grid max-h-56 grid-cols-1 gap-2 overflow-auto pr-1 sm:grid-cols-2">
                    {filteredCabinets.map((c) => {
                      const isSel = selected === c._id;
                      return (
                        <button
                          key={c._id}
                          type="button"
                          onClick={() => selectCabinet(c._id)}
                          onDoubleClick={() =>
                            navigate(`/app/cabinets/${c._id}`)
                          }
                          className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent/50 ${
                            isSel ? "border-primary bg-primary/5" : ""
                          }`}
                          title={t(
                            "Click to locate on map · double-click to open details",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {c.kind === "tv" ? (
                              <Tv className="size-3.5 shrink-0 text-sky-500" />
                            ) : (
                              <Zap className="size-3.5 shrink-0 text-amber-500" />
                            )}
                            <span className="truncate font-medium">
                              {c.name}
                            </span>
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                              {c.code}
                            </span>
                            {c.parentCabinetId &&
                              cabinetById.get(c.parentCabinetId) && (
                                <span className="shrink-0 text-[10px] text-muted-foreground">
                                  ← {cabinetById.get(c.parentCabinetId)!.code}
                                </span>
                              )}
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {c.zone && (
                              <span className="max-w-24 truncate text-[10px] text-muted-foreground">
                                {c.zone}
                              </span>
                            )}
                            <Badge
                              className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}
                            >
                              {t(c.status)}
                            </Badge>
                          </span>
                        </button>
                      );
                    })}
                    {filteredCabinets.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        {t("No cabinets match the filters.")}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>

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
                    <div className="space-y-2">
                      {missing.map((c) => (
                        <Link
                          key={c._id}
                          to={`/app/cabinets/${c._id}`}
                          className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm transition-colors hover:bg-accent/50"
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
                  <div className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground">
                    <p className="flex items-center gap-1.5">
                      <Cable className="size-3.5" />{" "}
                      {t("{count} TV cables loaded", { count: cables.length })}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Zap className="size-3.5" />{" "}
                      {t("{count} switches loaded", { count: switches.length })}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
