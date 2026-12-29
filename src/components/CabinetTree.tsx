import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Tree, {
  type CustomNodeElementProps,
  type TreeLinkDatum,
  type Orientation,
} from "react-d3-tree";
import { Link } from "react-router";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ancestorPathIds,
  buildForest,
  scopeToFocus,
  type TreeCabinet,
  type TreeNode,
} from "@/lib/cabinet-tree";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import { canCreateTasks } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  EyeOff,
  Filter,
  LocateFixed,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  PlugZap,
  Plus,
  Search,
  Tv,
  Wrench,
  X,
  Zap,
} from "lucide-react";

export type { TreeCabinet } from "@/lib/cabinet-tree";

type Point = { x: number; y: number };

/** Card geometry, shared by the layout estimate (fit / minimap) and the nodes. */
const NODE_SIZE = { x: 214, y: 96 };
const NODE_W = 188;
const NODE_H = 76;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.6;
/** Below this zoom the graph swaps cards for compact code-only pills. */
const SEMANTIC_ZOOM = 0.6;

const STATUS_DOT: Record<string, string> = {
  operational: "bg-emerald-500",
  maintenance: "bg-amber-500",
  offline: "bg-rose-500",
};

/** 4px left border carries the status without relying on color alone — every
 *  non-operational card also shows an icon and a text label. */
const STATUS_EDGE: Record<string, string> = {
  operational: "border-s-emerald-500",
  maintenance: "border-s-amber-500",
  offline: "border-s-rose-500",
};

/**
 * Smooth cubic-bezier connector: leaves each card horizontally and eases
 * into the next, reading as a natural cable/feed route.
 */
function smoothPath(
  linkDatum: TreeLinkDatum,
  orientation: Orientation,
): string {
  const s = linkDatum.source;
  const t = linkDatum.target;
  return orientation === "horizontal"
    ? `M ${s.y},${s.x} C ${(s.y + t.y) / 2},${s.x} ${(s.y + t.y) / 2},${t.x} ${t.y},${t.x}`
    : `M ${s.x},${s.y} C ${s.x},${(s.y + t.y) / 2} ${t.x},${(s.y + t.y) / 2} ${t.x},${t.y}`;
}

type GraphPoint = {
  id: string;
  depth: number;
  row: number;
  status: string;
  kind: string;
};

/**
 * Deterministic layout estimate (depth → column, leaf order → row). Mirrors
 * the d3 tree layout closely enough to drive the minimap, the fit-to-view
 * scale and camera moves without reaching into react-d3-tree internals.
 */
function layoutPoints(roots: TreeNode[]): {
  points: GraphPoint[];
  byId: Map<string, GraphPoint>;
  maxDepth: number;
  maxRow: number;
  rootRow: number;
} {
  const points: GraphPoint[] = [];
  let leafRow = 0;
  let maxDepth = 0;
  const visit = (node: TreeNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = node.children ?? [];
    let row: number;
    if (kids.length === 0) {
      row = leafRow++;
    } else {
      const rows = kids.map((kid) => visit(kid, depth + 1));
      row = (Math.min(...rows) + Math.max(...rows)) / 2;
    }
    points.push({
      id: String(node.attributes._id ?? ""),
      depth,
      row,
      status: String(node.attributes.status ?? "operational"),
      kind: String(node.attributes.kind ?? ""),
    });
    return row;
  };
  const rows = roots.map((root) => visit(root, 0));
  const rootRow = rows.length ? (Math.min(...rows) + Math.max(...rows)) / 2 : 0;
  const byId = new Map(points.filter((p) => p.id).map((p) => [p.id, p]));
  return {
    points,
    byId,
    maxDepth,
    maxRow: Math.max(0, leafRow - 1),
    rootRow,
  };
}

function CabinetNode({
  nodeDatum,
  compact,
  highlightId,
  matchIds,
  pathIds,
  dimOthers,
  onSelect,
  onHover,
  onToggle,
  onMore,
}: CustomNodeElementProps & {
  compact: boolean;
  highlightId?: string | null;
  matchIds?: Set<string> | null;
  pathIds?: Set<string> | null;
  /** Fade branches outside the path — only while hovering, never for a standing selection. */
  dimOthers?: boolean;
  onSelect?: (id: string) => void;
  onHover?: (id: string | null) => void;
  onToggle?: (id: string) => void;
  onMore?: (parentId: string) => void;
}) {
  const { t } = useLanguage();
  const kind = String(nodeDatum.attributes?.kind ?? "tv");
  const status = String(nodeDatum.attributes?.status ?? "operational");
  const zone = String(nodeDatum.attributes?.zone ?? "");
  const label = String(nodeDatum.attributes?.label ?? nodeDatum.name);
  const id = String(nodeDatum.attributes?._id ?? "");
  const moreOf = String(nodeDatum.attributes?.moreOf ?? "");
  const childCount = Number(nodeDatum.attributes?.childCount ?? 0);
  const alertSwitches = Number(nodeDatum.attributes?.alertSwitches ?? 0);
  const subtreeAlert = !!nodeDatum.attributes?.subtreeAlert;
  const subtreeWarn = !!nodeDatum.attributes?.subtreeWarn;
  const isCollapsed = !!nodeDatum.attributes?.collapsed;
  const amperage = String(nodeDatum.attributes?.amperage ?? "—");
  const switchCount = String(nodeDatum.attributes?.switchCount ?? "—");
  const customerCount = String(nodeDatum.attributes?.customerCount ?? "—");
  const isGrid = kind === "grid";
  const isTv = kind === "tv";
  const isInternet = kind === "internet";
  const highlighted = !!highlightId && id === highlightId && id !== "";
  const isMatch = !!matchIds && id !== "" && matchIds.has(id);
  const dimmed = !!dimOthers && !!pathIds && id !== "" && !pathIds.has(id);
  // Real warnings only: an offline cabinet or a suspended switch on it.
  const ownAlert = status === "offline" || alertSwitches > 0;
  // The virtual grid anchor aggregates its branch — it is never "broken"
  // itself, so it must not wear a warning triangle (see STEP 3).
  const branchWarning = !isGrid && !ownAlert && (subtreeAlert || subtreeWarn);

  if (kind === "more") {
    return (
      <g>
        <foreignObject width={140} height={28} x={-70} y={-14}>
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

  const warningTitle = ownAlert
    ? alertSwitches > 0
      ? t("{count} switch(es) not functioning", { count: alertSwitches })
      : t("This cabinet is offline")
    : branchWarning
      ? t("A cabinet or switch deeper in this branch needs attention")
      : "";

  return (
    <g
      className={cn("cabinet-tree-node", "transition-opacity duration-150")}
      onMouseEnter={() => id && onHover?.(id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <foreignObject
        width={compact ? 116 : NODE_W}
        height={compact ? 34 : NODE_H}
        x={compact ? -58 : -NODE_W / 2}
        y={compact ? -17 : -NODE_H / 2}
        style={{ overflow: "visible" }}
      >
        <div className="relative">
          {/* Opaque backing so connector lines never show through a dimmed card. */}
          <div className="rounded-lg bg-background">
            <div
              role="button"
              tabIndex={id ? 0 : -1}
              aria-label={
                id
                  ? t("{code}, {status}, zone {zone}", {
                      code: nodeDatum.name,
                      status: t(status),
                      zone: zone || "—",
                    })
                  : undefined
              }
              aria-current={highlighted ? "true" : undefined}
              onClick={() => id && onSelect?.(id)}
              onKeyDown={(e) => {
                if (!id) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect?.(id);
                }
              }}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-lg border border-s-4 bg-card shadow-sm outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring",
                compact ? "h-[32px] px-2" : "h-[68px] px-2",
                dimmed && "opacity-40",
                STATUS_EDGE[status] ?? "border-s-slate-400",
                highlighted
                  ? "ring-2 ring-primary/60 shadow-md"
                  : isMatch
                    ? "ring-1 ring-sky-400 dark:ring-sky-600"
                    : "border-border",
              )}
              title={
                id
                  ? t("{label} ({code}) — click for cabinet details", {
                      label,
                      code: nodeDatum.name,
                    })
                  : undefined
              }
            >
              {compact ? (
                <>
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      STATUS_DOT[status],
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-semibold">
                    {nodeDatum.name}
                  </span>
                  {ownAlert && (
                    <span title={warningTitle} className="inline-flex shrink-0">
                      <AlertTriangle className="size-3 text-rose-500" />
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-md text-white",
                      isGrid
                        ? "bg-foreground"
                        : isTv
                          ? "bg-sky-500"
                          : isInternet
                            ? "bg-violet-500"
                            : "bg-amber-500",
                    )}
                  >
                    {isGrid ? (
                      <PlugZap className="size-3.5" />
                    ) : isInternet ? (
                      <PlugZap className="size-3.5" />
                    ) : isTv ? (
                      <Tv className="size-3.5" />
                    ) : (
                      <Zap className="size-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    {/* Line 1 — code + status marker */}
                    <span className="flex items-center gap-1">
                      <span className="truncate font-mono text-xs font-bold leading-tight text-foreground">
                        {nodeDatum.name}
                      </span>
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          STATUS_DOT[status],
                        )}
                        aria-hidden
                      />
                      {status === "maintenance" && (
                        <span
                          title={t("under maintenance")}
                          className="inline-flex shrink-0"
                        >
                          <Wrench className="size-3 text-amber-600 dark:text-amber-400" />
                        </span>
                      )}
                      {(ownAlert || branchWarning) && (
                        <span
                          title={warningTitle}
                          className="inline-flex shrink-0"
                        >
                          <AlertTriangle
                            className={cn(
                              "size-3",
                              ownAlert ? "text-rose-500" : "text-amber-500",
                            )}
                          />
                        </span>
                      )}
                    </span>
                    {/* Line 2 — zone (the only thing allowed to truncate) */}
                    <span
                      className="block truncate text-[10px] leading-tight text-muted-foreground"
                      title={zone || label}
                    >
                      {zone || (isGrid ? t("Grid feed") : label || t(status))}
                    </span>
                    {/* Line 3 — capacity chips, never truncated */}
                    <span className="mt-0.5 flex items-center gap-1 whitespace-nowrap">
                      <span className="rounded bg-muted px-1 text-[10px] font-medium tabular-nums leading-4 text-foreground">
                        {isInternet ? "Internet" : `${amperage} A`}
                      </span>
                      <span className="rounded bg-muted px-1 text-[10px] font-medium tabular-nums leading-4 text-foreground">
                        {isInternet
                          ? `${nodeDatum.attributes?.internetCount ?? "—"} cables`
                          : `${switchCount} sw`}
                      </span>
                      <span className="truncate text-[10px] tabular-nums text-muted-foreground">
                        {customerCount} {t("clients")}
                      </span>
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Child count badge on the flow edge (right side of the card). */}
          {id && childCount > 0 && !compact && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle?.(id);
              }}
              aria-expanded={!isCollapsed}
              aria-label={
                isCollapsed
                  ? t("Show {count} connected cabinets", { count: childCount })
                  : t("Hide {count} connected cabinets", { count: childCount })
              }
              title={
                isCollapsed
                  ? t("Show {count} connected cabinets", { count: childCount })
                  : t("Hide {count} connected cabinets", { count: childCount })
              }
              className={cn(
                "absolute -right-3 top-1/2 z-10 flex h-6 min-w-8 -translate-y-1/2 cursor-pointer items-center justify-center gap-0.5 rounded-full border bg-background px-1.5 text-[10px] font-semibold tabular-nums shadow-sm transition-colors hover:border-primary hover:text-primary",
                isCollapsed
                  ? subtreeAlert
                    ? "border-rose-400 text-rose-600 dark:border-rose-700 dark:text-rose-400"
                    : "border-primary/50 text-primary"
                  : "text-muted-foreground",
              )}
            >
              {isCollapsed ? (
                <Plus className="size-2.5" aria-hidden />
              ) : (
                <Minus className="size-2.5" aria-hidden />
              )}
              {childCount > 99 ? "99+" : childCount}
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
  onSelect,
  /** Scope the graph to the focused cabinet's neighborhood (detail screen). */
  focusMode = false,
  /** Fill the viewport (network map) instead of a fixed 560px canvas. */
  fillHeight = false,
}: {
  cabinets: TreeCabinet[];
  focusCabinetId?: string;
  /** Called when a cabinet card is clicked (open details panel, etc.). */
  onCabinetClick?: (cabinetId: string) => void;
  /** Receives the current selection so the host page can react to it. */
  onSelect?: (cabinetId: string | null) => void;
  focusMode?: boolean;
  fillHeight?: boolean;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const mayCreateTask = canCreateTasks(user?.role);

  /** Empty set = every kind. */
  const [kinds, setKinds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [searchCursor, setSearchCursor] = useState(0);
  /** Summary number clicked → narrow the graph to that group. */
  const [groupFocus, setGroupFocus] = useState<
    "grid" | "maintenance" | "offline" | null
  >(null);
  const [located, setLocated] = useState<string | null>(focusCabinetId ?? null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [view, setView] = useState<{ zoom: number; translate: Point }>({
    zoom: 1,
    translate: { x: 80, y: 240 },
  });
  const [live, setLive] = useState<{ zoom: number; translate: Point }>({
    zoom: 1,
    translate: { x: 80, y: 240 },
  });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [fitted, setFitted] = useState(false);
  const [showAll, setShowAll] = useState(false);
  /** Graph rendered as a full-screen overlay (Esc or ✕ exits). */
  const [maximized, setMaximized] = useState(false);
  /** false = focused neighborhood; true = the whole network */
  const [wholeNetwork, setWholeNetwork] = useState(!focusMode);
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSaving, setTaskSaving] = useState(false);
  // Parent ids whose truncated child list is manually expanded.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  // Parent ids whose subtree is fully collapsed (badge click).
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const createTask = useMutation(api.tasks.createFollowUp);

  const byId = useMemo(
    () => new Map(cabinets.map((c) => [c._id, c])),
    [cabinets],
  );
  const selected = located ? byId.get(located) : undefined;

  const kindCounts = useMemo(() => {
    const counts = { tv: 0, electricity: 0, internet: 0 };
    for (const c of cabinets) counts[c.kind] += 1;
    return counts;
  }, [cabinets]);

  /** Cabinets the graph may draw, after the type filter and summary clicks. */
  const visible = useMemo(() => {
    let list = cabinets;
    if (kinds.size > 0) list = list.filter((c) => kinds.has(c.kind));
    if (groupFocus === "maintenance")
      list = list.filter((c) => c.status === "maintenance");
    if (groupFocus === "offline")
      list = list.filter((c) => c.status === "offline");
    if (groupFocus === "grid")
      list = list.filter(
        (c) =>
          !c.parentCabinetId ||
          !cabinets.some((p) => p._id === c.parentCabinetId),
      );
    return list;
  }, [cabinets, kinds, groupFocus]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      visible
        .filter(
          (c) =>
            c.code.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q) ||
            (c.zone ?? "").toLowerCase().includes(q),
        )
        .map((c) => c._id),
    );
  }, [search, visible]);

  const searchResults = useMemo(
    () => (matches ? visible.filter((c) => matches.has(c._id)) : []),
    [matches, visible],
  );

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
  const scoped = useMemo(
    () =>
      focusMode && focusCabinetId && !wholeNetwork && !matches
        ? scopeToFocus(visible, focusCabinetId)
        : visible,
    [focusMode, focusCabinetId, wholeNetwork, matches, visible],
  );

  const forest = useMemo(
    () =>
      buildForest(scoped, {
        kindFilter: "all",
        kinds: kinds.size > 0 ? [...kinds] : undefined,
        expandedGroups: effectiveExpanded ?? new Set(),
        collapsed: effectiveCollapsed,
      }),
    [scoped, kinds, effectiveExpanded, effectiveCollapsed],
  );

  const layout = useMemo(() => layoutPoints(forest), [forest]);

  // Active path: hovered node wins, otherwise the selection.
  const activeId = hovered ?? located;
  const pathIds = useMemo(() => {
    if (!activeId || !byId.has(activeId)) return null;
    return new Set(ancestorPathIds(cabinets, activeId));
  }, [activeId, byId, cabinets]);

  // ── Canvas measurement + fit to view ──────────────────────────────────────
  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 &&
        Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [maximized]);

  const fitView = useCallback(() => {
    if (!size.width || !size.height) return;
    const contentW = layout.maxDepth * NODE_SIZE.x + NODE_W + 32;
    const contentH = layout.maxRow * NODE_SIZE.y + NODE_H + 32;
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(
        MIN_ZOOM,
        Math.min(
          (size.width - 32) / Math.max(contentW, 1),
          (size.height - 24) / Math.max(contentH, 1),
        ),
      ),
    );
    const contentCenterY = (layout.maxRow * NODE_SIZE.y) / 2;
    const translate = {
      x: 40,
      y:
        size.height / 2 -
        (layout.rootRow * NODE_SIZE.y - contentCenterY) * zoom,
    };
    setView({ zoom, translate });
    setLive({ zoom, translate });
  }, [size, layout]);

  // Fit once the canvas has been measured (and again when the graph first
  // gains nodes), so the initial view never shows a half-empty canvas.
  useEffect(() => {
    if (fitted || !size.width || forest.length === 0) return;
    // Fit after the first paint so the layout is final before the camera moves
    // (and the placeholder skeleton covers the pre-fit frames).
    const frame = requestAnimationFrame(() => {
      fitView();
      setFitted(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [fitted, size.width, forest.length, fitView]);

  /** Move the camera so a node lands in the middle of the canvas. */
  const focusNode = useCallback(
    (id: string) => {
      const point = layout.byId.get(id);
      if (!point || !size.width || !size.height) return;
      const zoom = Math.max(view.zoom, 0.8);
      const translate = {
        x: size.width / 2 - point.depth * NODE_SIZE.x * zoom,
        y: size.height / 2 - point.row * NODE_SIZE.y * zoom,
      };
      setView({ zoom, translate });
      setLive({ zoom, translate });
    },
    [layout, size, view.zoom],
  );

  const stepSearch = (delta: number) => {
    if (searchResults.length === 0) return;
    const next =
      (searchCursor + delta + searchResults.length) % searchResults.length;
    setSearchCursor(next);
    const id = searchResults[next]._id;
    setLocated(id);
    onSelect?.(id);
    onCabinetClick?.(id);
    focusNode(id);
  };

  // Escape closes the details panel / exits full screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (maximized) {
        setMaximized(false);
        return;
      }
      if (located) {
        setLocated(null);
        onSelect?.(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized, located, onSelect]);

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

  const selectNode = (id: string) => {
    setLocated(id);
    onSelect?.(id);
    onCabinetClick?.(id);
  };

  if (cabinets.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
        {t(
          "No cabinets yet — create cabinets and set “Connected from” to see the feed hierarchy here.",
        )}
      </div>
    );
  }

  const gridFeeds = cabinets.filter(
    (c) =>
      !c.parentCabinetId || !cabinets.some((p) => p._id === c.parentCabinetId),
  ).length;
  const maintenanceCount = cabinets.filter(
    (c) => c.status === "maintenance",
  ).length;
  const offlineCount = cabinets.filter((c) => c.status === "offline").length;
  const gridRootEmpty =
    forest.length === 0 ||
    (forest.length === 1 &&
      forest[0].attributes?.kind === "grid" &&
      !(forest[0].children ?? []).length);
  const focusMissing =
    !!focusCabinetId && !scoped.some((c) => c._id === focusCabinetId);
  const compact = live.zoom < SEMANTIC_ZOOM;

  const typeLabel =
    kinds.size === 0
      ? t("All types")
      : [...kinds]
          .map((k) =>
            k === "internet"
              ? "Internet"
              : k === "tv"
                ? t("TV")
                : t("Electricity"),
          )
          .join(", ");

  const summary = (
    <span className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
      <SummaryNumber
        value={cabinets.length}
        label={t("cabinets")}
        active={groupFocus === null}
        onClick={() => setGroupFocus(null)}
      />
      <span aria-hidden>·</span>
      <SummaryNumber
        value={gridFeeds}
        label={t("grid feeds")}
        active={groupFocus === "grid"}
        onClick={() => setGroupFocus(groupFocus === "grid" ? null : "grid")}
      />
      <span aria-hidden>·</span>
      <SummaryNumber
        value={maintenanceCount}
        label={t("in maintenance")}
        active={groupFocus === "maintenance"}
        onClick={() =>
          setGroupFocus(groupFocus === "maintenance" ? null : "maintenance")
        }
      />
      <span aria-hidden>·</span>
      <SummaryNumber
        value={offlineCount}
        label={t("offline")}
        active={groupFocus === "offline"}
        onClick={() =>
          setGroupFocus(groupFocus === "offline" ? null : "offline")
        }
      />
    </span>
  );

  const graph = (
    <div
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-background",
        fillHeight ? "h-[calc(100dvh-15.5rem)] min-h-[420px]" : "h-[560px]",
        maximized && "h-full",
      )}
    >
      <div ref={canvasRef} className="relative min-h-0 flex-1 overflow-hidden">
        {gridRootEmpty ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
            {focusMissing
              ? t("The selected cabinet is outside the current type filter.")
              : t("No cabinets match this type filter.")}
          </div>
        ) : (
          <Tree
            data={forest}
            orientation="horizontal"
            pathFunc={smoothPath}
            translate={view.translate}
            zoom={view.zoom}
            nodeSize={NODE_SIZE}
            separation={{ siblings: 1.02, nonSiblings: 1.24 }}
            zoomable
            draggable
            collapsible={false}
            scaleExtent={{ min: MIN_ZOOM, max: MAX_ZOOM }}
            enableLegacyTransitions={false}
            onUpdate={(state) => {
              setLive((prev) =>
                Math.abs(prev.zoom - state.zoom) > 0.004 ||
                Math.abs(prev.translate.x - state.translate.x) > 0.5 ||
                Math.abs(prev.translate.y - state.translate.y) > 0.5
                  ? { zoom: state.zoom, translate: state.translate }
                  : prev,
              );
            }}
            renderCustomNodeElement={(props) => (
              <CabinetNode
                {...props}
                compact={compact}
                highlightId={located}
                matchIds={matches}
                pathIds={pathIds}
                dimOthers={hovered !== null}
                onSelect={selectNode}
                onHover={setHovered}
                onMore={toggleMore}
                onToggle={toggleCollapse}
              />
            )}
            pathClassFunc={(linkData: TreeLinkDatum) => {
              const target = String(linkData.target.data.attributes?._id ?? "");
              if (!pathIds || !target || !pathIds.has(target)) {
                return "cabinet-tree-link";
              }
              const source = String(linkData.source.data.attributes?._id ?? "");
              return !source || pathIds.has(source)
                ? "cabinet-tree-link cabinet-tree-link-active"
                : "cabinet-tree-link";
            }}
          />
        )}

        {!fitted && !gridRootEmpty && (
          <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 bg-background p-6">
            <Skeleton className="h-3 w-32" />
            <div className="flex flex-1 items-center justify-center gap-6">
              <Skeleton className="h-16 w-44 rounded-lg" />
              <Skeleton className="h-16 w-44 rounded-lg" />
              <Skeleton className="h-16 w-44 rounded-lg" />
            </div>
          </div>
        )}

        {/* Legend — small, collapsible, in the corner instead of a full row. */}
        <div className="absolute bottom-3 left-3 z-10 max-w-[calc(100%-16rem)]">
          <div className="rounded-lg border bg-background/95 text-[11px] text-muted-foreground shadow-sm backdrop-blur">
            <button
              type="button"
              onClick={() => setLegendOpen((v) => !v)}
              aria-expanded={legendOpen}
              className="flex w-full items-center gap-1.5 px-2 py-1 font-medium text-foreground"
            >
              <MapIcon className="size-3" />
              {t("Legend")}
              {legendOpen ? (
                <ChevronDown className="ml-auto size-3" />
              ) : (
                <ChevronUp className="ml-auto size-3" />
              )}
            </button>
            {legendOpen && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-2 py-1.5">
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded-full bg-emerald-500" />{" "}
                  {t("operational")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded-full bg-amber-500" />{" "}
                  {t("maintenance")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded-full bg-rose-500" />{" "}
                  {t("offline")}
                </span>
                <span className="flex items-center gap-1">
                  <AlertTriangle className="size-3 text-rose-500" />{" "}
                  {t("not functioning")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded bg-sky-500" />{" "}
                  {t("TV")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded bg-amber-500" />{" "}
                  {t("Electricity")}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block size-2 rounded bg-foreground" />{" "}
                  {t("Grid feed")}
                </span>
                <span className="flex items-center gap-1">
                  <svg width="22" height="8" aria-hidden>
                    <line
                      x1="0"
                      y1="4"
                      x2="22"
                      y2="4"
                      stroke="var(--primary)"
                      strokeWidth="2"
                      strokeDasharray="5 5"
                    />
                  </svg>
                  {t("active path")}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Minimap — tiny status dots + the current viewport rectangle. */}
        {minimapOpen && size.width > 0 && (
          <div className="absolute bottom-3 right-3 z-10 overflow-hidden rounded-lg border bg-background/95 shadow-sm">
            <button
              type="button"
              onClick={() => setMinimapOpen(false)}
              aria-label={t("Hide minimap")}
              title={t("Hide minimap")}
              className="absolute right-1 top-1 z-10 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <EyeOff className="size-3" />
            </button>
            <Minimap
              points={layout.points}
              maxDepth={layout.maxDepth}
              maxRow={layout.maxRow}
              live={live}
              size={size}
              onPan={(point) => {
                const zoom = view.zoom;
                const translate = {
                  x: size.width / 2 - point.x * zoom,
                  y: size.height / 2 - point.y * zoom,
                };
                setView({ zoom, translate });
                setLive({ zoom, translate });
              }}
            />
          </div>
        )}
        {!minimapOpen && (
          <Button
            variant="outline"
            size="sm"
            className="absolute bottom-3 right-3 z-10 h-7 gap-1 text-[11px]"
            onClick={() => setMinimapOpen(true)}
          >
            <MapIcon className="size-3" /> {t("Minimap")}
          </Button>
        )}

        {/* Floating view controls keep zoom/fit reachable on small screens. */}
        <div className="absolute right-3 top-3 z-10 flex gap-1 rounded-md border bg-background/95 p-0.5 shadow-sm">
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            title={t("Zoom out")}
            aria-label={t("Zoom out")}
            disabled={view.zoom <= MIN_ZOOM}
            onClick={() => {
              const zoom = Math.max(
                MIN_ZOOM,
                Math.round((view.zoom - 0.2) * 10) / 10,
              );
              setView((v) => ({ ...v, zoom }));
              setLive((v) => ({ ...v, zoom }));
            }}
          >
            <ChevronLeft className="size-3" />
          </Button>
          <span className="flex min-w-9 items-center justify-center text-[11px] font-medium tabular-nums text-muted-foreground">
            {Math.round(live.zoom * 100)}%
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            title={t("Zoom in")}
            aria-label={t("Zoom in")}
            disabled={view.zoom >= MAX_ZOOM}
            onClick={() => {
              const zoom = Math.min(
                MAX_ZOOM,
                Math.round((view.zoom + 0.2) * 10) / 10,
              );
              setView((v) => ({ ...v, zoom }));
              setLive((v) => ({ ...v, zoom }));
            }}
          >
            <ChevronRight className="size-3" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2">
      {/* ── ONE compact toolbar row ── */}
      <div className="flex flex-wrap items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-1.5">
              <Filter className="size-3.5" />
              <span className="max-w-32 truncate">{typeLabel}</span>
              <ChevronDown className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56 p-1">
            {[
              {
                kind: "internet" as const,
                label: "Internet cabinets",
                count: kindCounts.internet,
              },
              {
                kind: "tv" as const,
                label: t("TV cabinets"),
                count: kindCounts.tv,
              },
              {
                kind: "electricity" as const,
                label: t("Electricity cabinets"),
                count: kindCounts.electricity,
              },
            ].map((option) => {
              const on = kinds.has(option.kind);
              return (
                <button
                  key={option.kind}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  onClick={() =>
                    setKinds((prev) => {
                      const next = new Set(prev);
                      if (next.has(option.kind)) next.delete(option.kind);
                      else next.add(option.kind);
                      return next;
                    })
                  }
                  className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                >
                  <span>{option.label}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {option.count}
                  </span>
                </button>
              );
            })}
            {kinds.size > 0 && (
              <button
                type="button"
                onClick={() => setKinds(new Set())}
                className="mt-1 w-full rounded px-2 py-1.5 text-left text-xs text-primary hover:bg-accent"
              >
                {t("Show all types")}
              </button>
            )}
          </PopoverContent>
        </Popover>

        {focusMode && focusCabinetId && (
          <Button
            variant={wholeNetwork ? "secondary" : "outline"}
            size="sm"
            className="h-9"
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
        )}

        {/* Search — wide enough that the placeholder never truncates. */}
        <div className="relative min-w-[15rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchCursor(0);
            }}
            placeholder={t("Search cabinets")}
            aria-label={t("Search cabinets")}
            className="h-9 ps-8 pe-24 text-xs"
          />
          <div className="absolute end-1 top-1/2 flex -translate-y-1/2 items-center gap-0">
            {matches && (
              <span
                className="mr-0.5 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground"
                role="status"
                aria-live="polite"
              >
                {searchResults.length === 0
                  ? t("0 of {total}", { total: visible.length })
                  : t("{index} of {total}", {
                      index: Math.min(searchCursor + 1, searchResults.length),
                      total: searchResults.length,
                    })}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label={t("Previous match")}
              title={t("Previous match")}
              disabled={searchResults.length === 0}
              onClick={() => stepSearch(-1)}
            >
              <ChevronUp className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label={t("Next match")}
              title={t("Next match")}
              disabled={searchResults.length === 0}
              onClick={() => stepSearch(1)}
            >
              <ChevronDown className="size-3" />
            </Button>
          </div>
        </div>

        <div className="hidden min-w-0 lg:block">{summary}</div>

        <div className="flex items-center gap-1">
          <Button
            variant={showAll ? "secondary" : "outline"}
            size="sm"
            className="h-9 gap-1.5"
            title={
              showAll ? t("Show first children only") : t("Show every child")
            }
            onClick={() => {
              setShowAll((v) => !v);
              if (showAll) setCollapsed(new Set());
            }}
          >
            {showAll ? (
              <ChevronsDownUp className="size-3.5" />
            ) : (
              <ChevronsUpDown className="size-3.5" />
            )}
            <span className="hidden 2xl:inline">
              {showAll ? t("Collapse all") : t("Expand all")}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            title={t("Fit all cabinets in view")}
            onClick={() => {
              fitView();
              setFitted(true);
            }}
          >
            <LocateFixed className="size-3.5" />
            <span className="hidden 2xl:inline">{t("Fit")}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            title={
              maximized ? t("Exit full screen (Esc)") : t("Maximize the graph")
            }
            onClick={() => setMaximized((v) => !v)}
          >
            {maximized ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
            <span className="hidden 2xl:inline">
              {maximized ? t("Exit full screen") : t("Maximize")}
            </span>
          </Button>
        </div>
      </div>

      {/* Summary wraps under the toolbar on small screens. */}
      <div className="lg:hidden">{summary}</div>

      {/* Canvas + details panel. The panel narrows the canvas, and because the
          fit scale is only computed on demand the graph never jumps. */}
      <div className="flex min-h-0 flex-col gap-2 md:flex-row">
        {maximized ? (
          <div className="fixed inset-0 z-50 flex flex-col gap-2 bg-background p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <Network className="size-4 text-primary" />
                {t("Network topology — full screen")}
              </p>
              <div className="flex items-center gap-2">
                {summary}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMaximized(false)}
                >
                  <Minimize2 className="size-3.5" /> {t("Exit full screen")}
                </Button>
              </div>
            </div>
            {graph}
          </div>
        ) : (
          graph
        )}

        {selected && (
          <DetailsPanel
            cabinet={selected}
            byId={byId}
            parentsOf={cabinets}
            onClose={() => {
              setLocated(null);
              onSelect?.(null);
            }}
            onSelect={selectNode}
            canCreateTask={mayCreateTask}
            onCreateTask={() => {
              setTaskTitle(t("Check cabinet {code}", { code: selected.code }));
              setTaskOpen(true);
            }}
          />
        )}
      </div>

      <Dialog open={taskOpen} onOpenChange={setTaskOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Create a task")}</DialogTitle>
            <DialogDescription>
              {t(
                "The task is created for this tenant and can be assigned from the Tasks page.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cabinet-task-title">{t("Task title")}</Label>
            <Input
              id="cabinet-task-title"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTaskOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button
              disabled={taskSaving || taskTitle.trim().length === 0}
              onClick={async () => {
                if (!selected) return;
                setTaskSaving(true);
                try {
                  await createTask({
                    title: taskTitle.trim(),
                    description: t(
                      "Created from the network map for cabinet {code} ({zone}).",
                      {
                        code: selected.code,
                        zone: selected.zone ?? "—",
                      },
                    ),
                    priority: "medium",
                  });
                  toast.success(
                    t("Task created for {label}", { label: selected.code }),
                  );
                  setTaskOpen(false);
                } catch (error) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : t("Failed to create task"),
                  );
                } finally {
                  setTaskSaving(false);
                }
              }}
            >
              {taskSaving ? t("Creating…") : t("Create task")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Small clickable number used by the single summary line. */
function SummaryNumber({
  value,
  label,
  active,
  onClick,
}: {
  value: number;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded px-1 tabular-nums transition-colors hover:text-foreground",
        active && "font-semibold text-foreground",
      )}
    >
      {value} {label}
    </button>
  );
}

/** Minimap: tiny status dots plus the rectangle currently in view. */
function Minimap({
  points,
  maxDepth,
  maxRow,
  live,
  size,
  onPan,
}: {
  points: GraphPoint[];
  maxDepth: number;
  maxRow: number;
  live: { zoom: number; translate: Point };
  size: { width: number; height: number };
  onPan: (point: Point) => void;
}) {
  const W = 180;
  const H = 120;
  const pad = 8;
  const contentW = Math.max(maxDepth * NODE_SIZE.x, 1);
  const contentH = Math.max(maxRow * NODE_SIZE.y, 1);
  const scale = Math.max(
    0.0001,
    Math.min((W - pad * 2) / contentW, (H - pad * 2) / contentH),
  );
  const toMini = (point: Point) => ({
    x: pad + point.x * scale,
    y: pad + point.y * scale,
  });
  const viewport = {
    x: pad + (-live.translate.x / live.zoom) * scale,
    y: pad + (-live.translate.y / live.zoom) * scale,
    width: (size.width / live.zoom) * scale,
    height: (size.height / live.zoom) * scale,
  };

  const handle = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    onPan({
      x: (event.clientX - rect.left - pad) / scale,
      y: (event.clientY - rect.top - pad) / scale,
    });
  };

  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      role="presentation"
      className="block cursor-pointer bg-muted/30"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        handle(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) handle(event);
      }}
    >
      <rect
        {...viewport}
        fill="var(--primary)"
        fillOpacity={0.08}
        stroke="var(--primary)"
        strokeOpacity={0.7}
        strokeWidth={1}
        rx={2}
      />
      {points
        .filter((point) => point.id)
        .map((point) => {
          const at = toMini({
            x: point.depth * NODE_SIZE.x,
            y: point.row * NODE_SIZE.y,
          });
          return (
            <circle
              key={point.id}
              cx={at.x}
              cy={at.y}
              r={2.4}
              fill={
                point.status === "offline"
                  ? "#f43f5e"
                  : point.status === "maintenance"
                    ? "#f59e0b"
                    : "#10b981"
              }
            />
          );
        })}
    </svg>
  );
}

/** Right-hand details panel: identity, status, capacity, links, actions. */
function DetailsPanel({
  cabinet,
  byId,
  parentsOf,
  onClose,
  onSelect,
  canCreateTask,
  onCreateTask,
}: {
  cabinet: TreeCabinet;
  byId: Map<string, TreeCabinet>;
  parentsOf: TreeCabinet[];
  onClose: () => void;
  onSelect: (id: string) => void;
  canCreateTask: boolean;
  onCreateTask: () => void;
}) {
  const { t } = useLanguage();
  // Graph summaries are bounded; show a dash rather than inventing a number.
  const metric = (value: number | null | undefined, suffix = "") =>
    value == null ? "—" : `${Math.round(value).toLocaleString()}${suffix}`;
  const parent = cabinet.parentCabinetId
    ? byId.get(cabinet.parentCabinetId)
    : undefined;
  const children = parentsOf.filter((c) => c.parentCabinetId === cabinet._id);

  return (
    <aside className="flex max-h-[calc(100dvh-15.5rem)] w-full shrink-0 flex-col overflow-y-auto rounded-xl border bg-card p-3 md:w-[320px]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-mono text-sm font-semibold">
            {cabinet.kind === "internet" ? (
              <PlugZap className="size-3.5 text-violet-500" />
            ) : cabinet.kind === "tv" ? (
              <Tv className="size-3.5 text-sky-500" />
            ) : (
              <Zap className="size-3.5 text-amber-500" />
            )}
            <span className="truncate">{cabinet.code}</span>
          </p>
          <p
            className="mt-0.5 truncate text-xs text-muted-foreground"
            title={cabinet.name}
          >
            {cabinet.name}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={onClose}
          aria-label={t("Close panel")}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      <Badge
        className={cn(
          "mt-2 w-fit border-0",
          CABINET_STATUS_STYLE[cabinet.status],
        )}
      >
        {t(cabinet.status)}
      </Badge>

      <dl className="mt-3 space-y-1.5 text-xs">
        <Field label={t("Zone")} value={cabinet.zone || "—"} />
        <Field label={t("Capacity")} value={metric(cabinet.amperage, " A")} />
        <Field
          label={
            cabinet.kind === "internet" ? "Internet cables" : t("Switches")
          }
          value={metric(
            cabinet.kind === "internet"
              ? cabinet.internetCount
              : cabinet.switchCount,
          )}
        />
        <Field
          label={t("Linked clients")}
          value={metric(cabinet.customerCount)}
        />
      </dl>

      <div className="mt-3 space-y-1 text-xs">
        <p className="font-medium text-foreground">{t("Connected from")}</p>
        {parent ? (
          <button
            type="button"
            onClick={() => onSelect(parent._id)}
            className="font-mono text-primary hover:underline"
          >
            {parent.code}
          </button>
        ) : (
          <p className="text-muted-foreground">{t("Grid feed")}</p>
        )}
      </div>

      <div className="mt-3 space-y-1 text-xs">
        <p className="font-medium text-foreground">
          {t("Connected cabinets")} ({children.length})
        </p>
        {children.length === 0 ? (
          <p className="text-muted-foreground">{t("No downstream cabinets")}</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {children.slice(0, 12).map((child) => (
              <button
                key={child._id}
                type="button"
                onClick={() => onSelect(child._id)}
                className="rounded border px-1.5 py-0.5 font-mono text-[11px] text-primary hover:bg-accent"
              >
                {child.code}
              </button>
            ))}
            {children.length > 12 && (
              <span className="text-muted-foreground">
                +{children.length - 12}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-1.5">
        <Button asChild size="sm">
          <Link to={`/app/cabinets/${cabinet._id}`}>{t("View cabinet")}</Link>
        </Button>
        {canCreateTask && (
          <Button size="sm" variant="outline" onClick={onCreateTask}>
            {t("Create task")}
          </Button>
        )}
      </div>
    </aside>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className="truncate font-medium tabular-nums text-foreground"
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}
