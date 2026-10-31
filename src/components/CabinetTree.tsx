import { useEffect, useMemo, useState } from "react";
import Tree, { type CustomNodeElementProps, type TreeLinkDatum, type Orientation } from "react-d3-tree";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildForest,
  scopeToFocus,
  type TreeCabinet,
} from "@/lib/cabinet-tree";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n";
import {
  AlertTriangle,
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  LocateFixed,
  Network,
  PlugZap,
  Radio,
  Tv,
  Zap,
  Search,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Expand,
  Shrink,
} from "lucide-react";

export type { TreeCabinet } from "@/lib/cabinet-tree";

const STATUS_DOT: Record<string, string> = {
  operational: "bg-emerald-500",
  maintenance: "bg-amber-500",
  offline: "bg-rose-500",
};

/**
 * Smooth cubic-bezier connector: leaves each card horizontally and eases
 * into the next, reading as a natural cable/feed route. Animated dash
 * styling lives in index.css under `.cabinet-tree-link`.
 */
function smoothPath(linkDatum: TreeLinkDatum, orientation: Orientation): string {
  const s = linkDatum.source;
  const t = linkDatum.target;
  return orientation === "horizontal"
    ? `M ${s.y},${s.x} C ${(s.y + t.y) / 2},${s.x} ${(s.y + t.y) / 2},${t.x} ${t.y},${t.x}`
    : `M ${s.x},${s.y} C ${s.x},${(s.y + t.y) / 2} ${t.x},${(s.y + t.y) / 2} ${t.x},${t.y}`;
}

function CabinetNode({
  nodeDatum,
  onLocate,
  highlightId,
  onMore,
  matchIds,
  onToggle,
  onOpen,
}: CustomNodeElementProps & {
  onLocate?: (id: string) => void;
  highlightId?: string | null;
  onMore?: (parentId: string) => void;
  matchIds?: Set<string> | null;
  onToggle?: (id: string) => void;
  onOpen?: (id: string) => void;
}) {
  const { t } = useLanguage();
  const kind = String(nodeDatum.attributes?.kind ?? "tv");
  const status = String(nodeDatum.attributes?.status ?? "operational");
  const label = String(nodeDatum.attributes?.label ?? nodeDatum.name);
  const zone = String(nodeDatum.attributes?.zone ?? "");
  const amperage = String(nodeDatum.attributes?.amperage ?? "—");
  const switchCount = String(nodeDatum.attributes?.switchCount ?? "—");
  const customerCount = String(nodeDatum.attributes?.customerCount ?? "—");
  const id = String(nodeDatum.attributes?._id ?? "");
  const moreOf = String(nodeDatum.attributes?.moreOf ?? "");
  const childCount = Number(nodeDatum.attributes?.childCount ?? 0);
  const alertSwitches = Number(nodeDatum.attributes?.alertSwitches ?? 0);
  const subtreeAlert = !!nodeDatum.attributes?.subtreeAlert;
  const subtreeWarn = !!nodeDatum.attributes?.subtreeWarn;
  const isCollapsed = !!nodeDatum.attributes?.collapsed;
  const isGrid = kind === "grid";
  const isTv = kind === "tv";
  const highlighted = !!highlightId && id === highlightId;
  const isMatch = !!matchIds && id !== "" && matchIds.has(id);
  const hasAlert = status === "offline" || alertSwitches > 0;

  if (kind === "more") {
    return (
      <g>
        <foreignObject width={120} height={26} x={-60} y={-13}>
          <button
            type="button"
            onClick={() => moreOf && onMore?.(moreOf)}
            className="w-full rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-center text-[11px] font-medium text-primary transition-colors hover:bg-primary/20"
          >
            {nodeDatum.name} ↓
          </button>
        </foreignObject>
      </g>
    );
  }

  return (
    <g>
      <foreignObject width={148} height={78} x={-74} y={-39} style={{ overflow: "visible" }}>
        <div className="relative">
          <div
            onClick={() => {
              if (!id) return;
              onLocate?.(id);
              onOpen?.(id);
            }}
            className={cn(
              "flex h-[70px] w-36 cursor-pointer items-center gap-2 rounded-lg border bg-card px-2 shadow-sm transition-shadow hover:shadow-md",
              highlighted
                ? "border-primary ring-2 ring-primary/50 shadow-md"
                : isMatch
                  ? "border-sky-400 ring-1 ring-sky-300/60 dark:border-sky-600"
                  : status === "offline"
                    ? "border-rose-400 bg-rose-50/70 ring-1 ring-rose-300 dark:border-rose-700 dark:bg-rose-950/30 dark:ring-rose-800/60"
                    : status === "maintenance"
                      ? "border-amber-300 dark:border-amber-800"
                      : "border-border",
            )}
            title={t("{label} ({code}) — click for switches & details", { label, code: nodeDatum.name })}
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-md text-white",
                isGrid ? "bg-foreground" : isTv ? "bg-sky-500" : "bg-amber-500",
              )}
            >
              {isGrid ? (
                <PlugZap className="size-3.5" />
              ) : isTv ? (
                <Tv className="size-3.5" />
              ) : (
                <Zap className="size-3.5" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              {/* §14.2 — code is the primary text. */}
              <span className="flex items-center gap-1">
                <span className="block truncate font-mono text-xs font-semibold leading-tight text-foreground">
                  {nodeDatum.name}
                </span>
                {hasAlert && (
                  <AlertTriangle className="size-3 shrink-0 text-rose-500" />
                )}
                {!hasAlert && subtreeWarn && status === "operational" && (
                  <AlertTriangle className="size-3 shrink-0 text-amber-500" />
                )}
              </span>
              <span className="flex items-center gap-1">
                <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[status])} />
                <span className="truncate text-[10px] leading-tight text-muted-foreground">
                  {alertSwitches > 0
                    ? `${alertSwitches} down · ${zone || status}`
                    : zone || status}
                </span>
              </span>
              {id && (
                <span className="block truncate text-[10px] leading-tight text-muted-foreground" title={t("{amperage} A · {switches} switches · {customers} clients", { amperage, switches: switchCount, customers: customerCount })}>
                  {amperage} A · {switchCount} sw · {customerCount} {t("Clients").toLowerCase()}
                </span>
              )}
            </span>
          </div>
          {/* Collapse/expand chevron: org-chart convention with hidden-count
              badge. Red when the (possibly collapsed) subtree contains an
              alert; amber for a maintenance-only subtree. */}
          {id && childCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle?.(id);
              }}
              className={cn(
                "absolute -right-3 top-1/2 z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border bg-background text-[10px] font-semibold text-muted-foreground shadow-sm transition-colors hover:border-primary hover:text-primary",
                isCollapsed
                  ? subtreeAlert
                    ? "border-rose-400 bg-rose-50 text-rose-600 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-400"
                    : subtreeWarn
                      ? "border-amber-400 bg-amber-50 text-amber-600 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                      : "border-primary/50 bg-primary/10 text-primary"
                  : "",
              )}
              title={
                isCollapsed
                  ? t("Show {count} fed cabinet(s)", { count: childCount })
                  : t("Hide fed cabinets")
              }
            >
              {isCollapsed ? (
                <ChevronRight className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
              {isCollapsed && childCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[8px] font-bold text-primary-foreground">
                  {childCount > 9 ? "9+" : childCount}
                </span>
              )}
            </button>
          )}
        </div>
      </foreignObject>
    </g>
  );
}

/**
 * Upstream/downstream cabinet topology as an interactive tree graph
 * (left → right: grid feed on the left, distribution endpoints on the
 * right). Pure layout lives in @/lib/cabinet-tree (unit tested); this
 * component handles interaction + rendering.
 */
export function CabinetTree({
  cabinets,
  focusCabinetId,
  onCabinetClick,
  /** Scope the graph to the focused cabinet's neighborhood (detail screen). */
  focusMode = false,
}: {
  cabinets: TreeCabinet[];
  focusCabinetId?: string;
  /** Called when a cabinet card is clicked (open details panel, etc.). */
  onCabinetClick?: (cabinetId: string) => void;
  focusMode?: boolean;
}) {
  const { t } = useLanguage();
  const [kindFilter, setKindFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [large, setLarge] = useState(false);
  const [located, setLocated] = useState<string | null>(focusCabinetId ?? null);
  const [zoom, setZoom] = useState(1);
  const [showAll, setShowAll] = useState(false);
  /** Graph rendered as a full-screen overlay (Esc or ✕ exits). */
  const [maximized, setMaximized] = useState(false);
  /** false = focused neighborhood; true = the whole network */
  const [wholeNetwork, setWholeNetwork] = useState(false);
  // Parent ids whose truncated child list is manually expanded.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  // Parent ids whose subtree is fully collapsed (chevron click).
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      cabinets
        .filter(
          (c) =>
            c.code.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q),
        )
        .map((c) => c._id),
    );
  }, [search, cabinets]);

  // Searching (or the "expand all" toggle) reveals every group at once.
  const effectiveExpanded = useMemo(() => {
    if (showAll || matches) return null; // null = no truncation anywhere
    return expandedGroups;
  }, [showAll, matches, expandedGroups]);

  const effectiveCollapsed = useMemo(() => {
    if (matches) return new Set<string>(); // searching shows everything
    return collapsed;
  }, [matches, collapsed]);

  // In focus mode, scope the graph to the focused cabinet's neighborhood
  // (upstream chain + downstream subtree) unless the user opts into the
  // whole network. An active search ALSO escapes the scope — otherwise a
  // query matching a cabinet outside the neighborhood could never surface.
  // The focus cabinet's own children stay collapsed behind their chevron
  // so the card dominates the view.
  const scoped = useMemo(
    () =>
      focusMode && focusCabinetId && !wholeNetwork && !matches
        ? scopeToFocus(cabinets, focusCabinetId)
        : cabinets,
    [focusMode, focusCabinetId, wholeNetwork, matches, cabinets],
  );

  const forest = useMemo(
    () =>
      buildForest(scoped, {
        kindFilter,
        expandedGroups: effectiveExpanded ?? new Set(),
        collapsed: effectiveCollapsed,
      }),
    [scoped, kindFilter, effectiveExpanded, effectiveCollapsed],
  );

  const toggleMore = (parentId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  const toggleCollapse = (parentId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  // Esc exits the full-screen graph.
  useEffect(() => {
    if (!maximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMaximized(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized]);

  if (cabinets.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
        No cabinets yet — create cabinets and set “Connected from” to see the
        feed hierarchy here.
      </div>
    );
  }

  const unlinked = cabinets.filter(
    (c) =>
      !c.parentCabinetId ||
      !cabinets.some((p) => p._id === c.parentCabinetId),
  ).length;

  // Empty states: the GRID root may have no children under a kind filter,
  // and a scoped/single-root graph filtered to the other kind may have no
  // roots at all — both must show the hint instead of a blank canvas.
  const focusMissing =
    !!focusCabinetId &&
    !scoped.some((c) => c._id === focusCabinetId);
  const gridRootEmpty =
    forest.length === 0 ||
    (forest.length === 1 &&
      forest[0].attributes?.kind === "grid" &&
      !(forest[0].children ?? []).length);

  // The graph itself — rendered inline normally, or inside the full-screen
  // overlay when maximized (same Tree instance shape, both keep zoom state).
  // §12.1: clean white canvas, subtle border, compact toolbar area.
  const graph = (
    <div
      className={cn(
        "relative overflow-auto rounded-lg border bg-background p-2",
        maximized ? "h-full w-full" : large ? "h-[560px]" : "h-[380px]",
      )}
    >
      {gridRootEmpty ? (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {focusMissing
            ? t("The selected cabinet is outside the current type filter.")
            : t("No cabinets match this type filter.")}
        </div>
      ) : (
        <Tree
          data={forest}
          orientation="horizontal"
          pathFunc={smoothPath}
          translate={{
            // Focus mode: the scoped graph is small and roots at the
            // upstream chain — start near the left so the focus card sits
            // in frame with its subtree visible to the right.
            x: focusMode && !wholeNetwork ? 90 : 120,
            y: maximized ? 320 : large ? 280 : 190,
          }}
          nodeSize={{ x: 190, y: 84 }}
          separation={{ siblings: 1.05, nonSiblings: 1.3 }}
          zoomable
          zoom={zoom}
          scaleExtent={{ min: 0.4, max: 1.6 }}
          enableLegacyTransitions={false}
          renderCustomNodeElement={(props) => (
            <CabinetNode
              {...props}
              onLocate={(id) => setLocated(id)}
              highlightId={located}
              onMore={toggleMore}
              matchIds={matches}
              onToggle={toggleCollapse}
              onOpen={onCabinetClick}
            />
          )}
          pathClassFunc={() => "cabinet-tree-link"}
        />
      )}
    </div>
  );

  return (
    <div className="space-y-2.5">
      {/* §12.2 — toolbar row: LEFT = data controls, RIGHT = view controls. */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        {/* LEFT — scope / type filter / search */}
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          {focusMode && focusCabinetId && (
            <ToolCaption label={t("Scope")}>
              <Button
                variant={wholeNetwork ? "secondary" : "outline"}
                size="sm"
                className="h-7"
                onClick={() => setWholeNetwork((v) => !v)}
                title={
                  wholeNetwork
                    ? t("Back to this cabinet's neighborhood")
                    : t("Show every cabinet in the network")
                }
              >
                {wholeNetwork ? (
                  <LocateFixed className="size-3.5" />
                ) : (
                  <Network className="size-3.5" />
                )}
                {wholeNetwork ? t("This cabinet") : t("Whole network")}
              </Button>
            </ToolCaption>
          )}
          <ToolCaption label={t("Type filter")}>
            <Select value={kindFilter} onValueChange={setKindFilter}>
              <SelectTrigger size="sm" className="h-7 w-36" aria-label={t("Type filter")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All types")}</SelectItem>
                <SelectItem value="tv">{t("TV cabinets")}</SelectItem>
                <SelectItem value="electricity">{t("Electricity cabinets")}</SelectItem>
              </SelectContent>
            </Select>
          </ToolCaption>
          <ToolCaption label={t("Find & highlight")}>
            <div className="relative w-44">
              <Search className="absolute start-2.5 top-1.5 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("Highlight code or name…")}
                className="h-7 ps-8 text-xs"
              />
            </div>
          </ToolCaption>
        </div>

        {/* RIGHT — expand-all (full page only) / canvas size / zoom / maximize */}
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          {!focusMode && (
            <ToolCaption label={t("Show or hide every branch")}>
              <Button
                variant={showAll ? "secondary" : "outline"}
                size="sm"
                className="h-7"
                onClick={() => {
                  setShowAll((v) => !v);
                  if (showAll) setCollapsed(new Set()); // collapse-all resets chevrons
                }}
                title={showAll ? t("Show first children only") : t("Show every child")}
              >
                {showAll ? <Shrink className="size-3.5" /> : <Expand className="size-3.5" />}
                {showAll ? t("Collapse all") : t("Expand all")}
              </Button>
            </ToolCaption>
          )}
          <ToolCaption label={t("Bigger or smaller canvas")}>
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              onClick={() => setLarge((v) => !v)}
              title={large ? t("Compact view") : t("Expanded view")}
            >
              {large ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              {large ? t("Compact") : t("Expanded")}
            </Button>
          </ToolCaption>
          <ToolCaption label={t("Zoom (or scroll on the graph)")}>
            {/* §12.7 — compact grouped zoom: − % + in one bordered pill. */}
            <div className="flex items-center gap-0.5 rounded-md border bg-background p-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                title={t("Zoom out")}
                disabled={zoom <= 0.4}
                onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.2) * 10) / 10))}
              >
                <ZoomOut className="size-3" />
              </Button>
              <button
                type="button"
                className="min-w-9 text-center text-[11px] font-medium tabular-nums text-muted-foreground hover:text-foreground"
                title={t("Reset zoom")}
                onClick={() => setZoom(1)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                title={t("Zoom in")}
                disabled={zoom >= 1.6}
                onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.2) * 10) / 10))}
              >
                <ZoomIn className="size-3" />
              </Button>
            </div>
          </ToolCaption>
          <ToolCaption label={t("Full screen (Esc exits)")}>
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              onClick={() => setMaximized((v) => !v)}
              title={maximized ? t("Exit full screen") : t("Maximize the graph")}
            >
              {maximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              {maximized ? t("Exit full screen") : t("Maximize")}
            </Button>
          </ToolCaption>
        </div>
      </div>

      {/* Info strip: node count (easy to scan) + flow hint, secondary type. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
        <span className="text-xs font-medium text-foreground">
          {focusMode && !wholeNetwork
            ? t("{count} in view (of {total}) — centered on {code}", { count: scoped.length, total: cabinets.length, code: cabinetById(cabinets, focusCabinetId!)?.code ?? t("cabinet") })
            : t("{count} cabinets · {unlinked} fed directly from the grid", { count: cabinets.length, unlinked })}
        </span>
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <ArrowDownUp className="size-3 rotate-90" /> {t("flow: left → right")}
        </span>
      </div>

      {/* Legend — grouped: TYPES | STATUS | CONNECTIONS | located action.
          Same meanings, same colors; only grouping/typography improved (§13). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide">{t("Types")}</span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded bg-sky-500" /> {t("TV cabinet")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded bg-foreground" /> {t("Grid feed")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded bg-amber-500" /> {t("Electricity cabinet")}
          </span>
        </span>
        <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide">{t("Status")}</span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-emerald-500" /> {t("operational")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-amber-500" /> {t("maintenance")}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full bg-rose-500" /> {t("offline")}
          </span>
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3 text-rose-500" /> {t("not functioning")}
          </span>
        </span>
        <span className="hidden h-4 w-px bg-border sm:block" aria-hidden />
        <span className="flex items-center gap-1.5">
          <svg width="26" height="8" aria-hidden>
            <line x1="0" y1="4" x2="26" y2="4" stroke="var(--primary)" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />
          </svg>
          {t("feed (animated)")}
        </span>
        {located && cabinetById(cabinets, located) && (
          <span className="ml-auto flex items-center gap-2">
            <Badge variant="secondary" className="gap-1.5 rounded-full">
              <Radio className="size-3" />
              {cabinetById(cabinets, located)!.code}
            </Badge>
            <Button asChild size="sm" variant="ghost" className="h-7 text-xs">
              <Link to={`/app/cabinets/${located}`}>{t("Open details →")}</Link>
            </Button>
          </span>
        )}
      </div>

      {maximized ? (
        <div className="fixed inset-0 z-50 flex flex-col gap-2 bg-background p-4">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 text-sm font-medium">
              <ArrowDownUp className="size-4 rotate-90 text-primary" />
              {t("Network topology — full screen")}
              <span className="text-xs font-normal text-muted-foreground">
                {t("scroll to zoom · drag to pan · Esc to exit")}
              </span>
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMaximized(false)}
            >
              <Minimize2 className="size-4" /> {t("Exit full screen")}
            </Button>
          </div>
          {graph}
        </div>
      ) : (
        graph
      )}
    </div>
  );
}

function cabinetById(cabinets: TreeCabinet[], id: string) {
  return cabinets.find((c) => c._id === id);
}

/**
 * Wraps a toolbar control with a small always-visible caption underneath,
 * so every action is self-explanatory without hunting for hover tooltips.
 */
function ToolCaption({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-1">
      {children}
      <span className="text-[10px] leading-none text-muted-foreground">
        {label}
      </span>
    </div>
  );
}
