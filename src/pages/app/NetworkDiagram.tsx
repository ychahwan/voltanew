import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Focus,
  Map as MapIcon,
  Maximize,
  Minimize,
  Minus,
  Network,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { usePaginatedQuery } from "convex/react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { StatusBadge } from "@/components/StatusBadge";
import {
  AssetShape,
  SceneDefinitions,
  type NetworkAssetKind,
} from "@/components/NetworkAssetArt";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/lib/i18n";
import {
  affectedNodes,
  diagramLayout,
  hiddenBranchNodes,
  traceConnections,
  traceNodeIds,
  type DiagramConnection,
  type DiagramPoint,
} from "@/lib/network-diagram";
import "./overview/power-flow.css";
import "./network-diagram.css";

type DiagramNode = DiagramConnection & {
  code: string;
  serviceLabel?: string;
  kind?: string;
  name?: string;
  type: NetworkAssetKind;
  status: string | null;
  href: string;
  cabinetId?: Id<"cabinets">;
  location?: string;
};

const typeLabels = {
  cabinet: "Cabinet",
  switch: "Switch",
  cable: "TV cable",
  customer: "Customer",
} as const;
const assetKinds = Object.keys(typeLabels) as NetworkAssetKind[];
const doubleClickWindow = 380;

export default function NetworkDiagram() {
  const { t, dir } = useLanguage();
  const artId = `diagram-${useId()}`;
  const topology = usePaginatedQuery(
    api.cabinets.topologyPage,
    {},
    { initialNumItems: 50 },
  );
  const { status, loadMore, results } = topology;
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(50);
  }, [status, loadMore]);

  const [expanded, setExpanded] = useState<Id<"cabinets">>();
  const cabinet = results.find((row) => row._id === expanded);
  const switches = usePaginatedQuery(
    api.cabinets.switchesPage,
    cabinet?.kind === "electricity" ? { cabinetId: cabinet._id } : "skip",
    { initialNumItems: 24 },
  );
  const cables = usePaginatedQuery(
    api.cabinets.cablesPage,
    cabinet?.kind === "tv" ? { cabinetId: cabinet._id } : "skip",
    { initialNumItems: 24 },
  );
  const internet = usePaginatedQuery(
    api.internet.cables,
    cabinet?.kind === "internet" ? { cabinetId: cabinet._id } : "skip",
    { initialNumItems: 24 },
  );
  const inventory =
    cabinet?.kind === "internet"
      ? internet
      : cabinet?.kind === "tv"
        ? cables
        : switches;
  const [selectedId, setSelected] = useState<string>();
  const [traceId, setTraceId] = useState<string>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [moved, setMoved] = useState(() => new Map<string, DiagramPoint>());
  const [zoom, setZoom] = useState<number>();
  const [maximized, setMaximized] = useState(false);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [paused, setPaused] = useState(false);
  const [showSwitches, setShowSwitches] = useState(false);
  const [showCustomers, setShowCustomers] = useState(false);
  const [search, setSearch] = useState("");
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const board = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | SVGElement | null>(null);
  const drag = useRef<{
    pointer: number;
    start: DiagramPoint;
    origin: DiagramPoint;
    moving: boolean;
  } | null>(null);
  const pan = useRef<{
    pointer: number;
    start: DiagramPoint;
    scroll: DiagramPoint;
  } | null>(null);
  const wheelScroll = useRef<DiagramPoint | null>(null);
  const pendingClick = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  useEffect(
    () => () => {
      if (pendingClick.current) clearTimeout(pendingClick.current.timer);
    },
    [],
  );

  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setViewport({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const cabinetNodes = useMemo<DiagramNode[]>(
    () =>
      results.map((row) => ({
        kind: row.kind,
        serviceLabel:
          row.kind === "internet" ? t("Internet cabinet") : undefined,
        id: row._id,
        parent: row.parentCabinetId,
        code: row.code,
        name: row.name,
        status: row.status,
        type: "cabinet",
        cabinetId: row._id,
        location: row.location,
        href: `/app/cabinets/${row._id}`,
      })),
    [results, t],
  );
  const deviceNodes = useMemo<DiagramNode[]>(
    () =>
      cabinet
        ? inventory.results.flatMap((device) => {
            const isCable = cabinet.kind !== "electricity";
            const isInternet = cabinet.kind === "internet";
            return [
              {
                serviceLabel: isInternet ? t("Internet cable") : undefined,
                id: device._id,
                parent: cabinet._id,
                code: device.code,
                status: device.status,
                type: isCable ? "cable" : "switch",
                href: isInternet
                  ? `/app/cabinets/${cabinet._id}`
                  : `/app/network/${isCable ? "cables" : "switches"}/${device._id}`,
              },
              {
                id: `${device._id}:${device.clientId}`,
                parent: device._id,
                code: device.clientCode,
                name: device.clientName,
                status: device.clientStatus,
                type: "customer",
                href: `/app/clients/${device.clientId}`,
              },
            ];
          })
        : [],
    [cabinet, inventory.results, t],
  );
  const nodes = useMemo(
    () => [...cabinetNodes, ...deviceNodes],
    [cabinetNodes, deviceNodes],
  );
  const cabinetLevels = useMemo(
    () => diagramLayout(cabinetNodes).levelsById,
    [cabinetNodes],
  );
  const affected = useMemo(() => affectedNodes(nodes, off), [nodes, off]);
  const selected = nodes.find((node) => node.id === selectedId);
  const drawerOpen = detailsOpen && !!selected;
  useEffect(() => {
    if (!maximized || drawerOpen) return;
    const exitOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setMaximized(false);
      fullscreenButton.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", exitOnEscape);
    return () => window.removeEventListener("keydown", exitOnEscape);
  }, [drawerOpen, maximized]);
  const traced = nodes.find((node) => node.id === traceId);
  const detailsCabinetId = detailsOpen ? selected?.cabinetId : undefined;
  const {
    results: statsRows,
    status: statsStatus,
    loadMore: loadStats,
  } = usePaginatedQuery(
    api.cabinets.topologyStatsPage,
    showSwitches || showCustomers || detailsCabinetId ? {} : "skip",
    { initialNumItems: 25 },
  );
  const statsById = useMemo(
    () => new Map(statsRows.map((row) => [row.cabinetId, row])),
    [statsRows],
  );
  const selectedStats = detailsCabinetId
    ? statsById.get(detailsCabinetId)
    : undefined;
  useEffect(() => {
    if (
      statsStatus === "CanLoadMore" &&
      (showSwitches || showCustomers || (detailsCabinetId && !selectedStats))
    )
      loadStats(25);
  }, [
    detailsCabinetId,
    loadStats,
    selectedStats,
    showCustomers,
    showSwitches,
    statsStatus,
  ]);
  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const hasChildren = useMemo(
    () => new Set(nodes.map((node) => node.parent)),
    [nodes],
  );
  const hidden = useMemo(
    () => hiddenBranchNodes(nodes, collapsed),
    [nodes, collapsed],
  );
  const trace = useMemo(
    () =>
      traceId && nodeById.has(traceId)
        ? traceConnections(nodes, traceId)
        : undefined,
    [nodes, nodeById, traceId],
  );
  const upstream = useMemo(() => new Set(trace?.upstream), [trace]);
  const tracedIds = useMemo(
    () => (traceId && trace ? traceNodeIds(traceId, trace) : undefined),
    [traceId, trace],
  );
  const visibleNodes = useMemo(
    () =>
      nodes.filter(
        (node) =>
          (!tracedIds || tracedIds.has(node.id)) &&
          (!hidden.has(node.id) ||
            node.id === traceId ||
            upstream.has(node.id)),
      ),
    [nodes, tracedIds, hidden, traceId, upstream],
  );
  const layout = useMemo(() => diagramLayout(visibleNodes), [visibleNodes]);
  const fit = Math.min(
    1,
    (viewport.width || 700) / layout.width,
    Math.max(1, (viewport.height || 450) - 4) / layout.height,
  );
  const scale = zoom ?? fit;
  const minZoom = Math.min(fit, 0.12);
  const insetX = (at: number) =>
    Math.max(0, (viewport.width - layout.width * at) / 2);
  const insetY = (at: number) =>
    Math.max(0, (viewport.height - layout.height * at) / 2);
  useLayoutEffect(() => {
    const next = wheelScroll.current;
    if (next) board.current?.scrollTo(next.x, next.y);
    wheelScroll.current = null;
  }, [scale]);

  useEffect(() => {
    const view = board.current;
    if (!view) return;
    const zoomAtPointer = (event: WheelEvent) => {
      if (!event.deltaY || event.shiftKey) return;
      event.preventDefault();
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? view.clientHeight
            : 1;
      const next = Math.max(
        minZoom,
        Math.min(
          2.5,
          scale *
            Math.exp(
              -Math.max(-240, Math.min(240, event.deltaY * unit)) * 0.0025,
            ),
        ),
      );
      if (next === scale) return;
      const rect = view.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const offsetX = (at: number) =>
        Math.max(0, (view.clientWidth - layout.width * at) / 2);
      const offsetY = (at: number) =>
        Math.max(0, (view.clientHeight - layout.height * at) / 2);
      wheelScroll.current = {
        x:
          ((view.scrollLeft + x - offsetX(scale)) * next) / scale +
          offsetX(next) -
          x,
        y:
          ((view.scrollTop + y - offsetY(scale)) * next) / scale +
          offsetY(next) -
          y,
      };
      setZoom(next);
    };
    view.addEventListener("wheel", zoomAtPointer, { passive: false });
    return () => view.removeEventListener("wheel", zoomAtPointer);
  }, [layout.height, layout.width, minZoom, scale]);
  const matches = search.trim()
    ? cabinetNodes.filter((node) =>
        `${node.code} ${node.name} ${node.location ?? ""}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
      )
    : [];
  const point = (id: string) => {
    const base = layout.positions.get(id);
    const offset = moved.get(id);
    return (
      base &&
      (offset
        ? {
            x: Math.max(70, Math.min(layout.width - 70, base.x + offset.x)),
            y: Math.max(90, Math.min(layout.height - 84, base.y + offset.y)),
          }
        : base)
    );
  };
  const move = (id: string, next: DiagramPoint) => {
    const base = layout.positions.get(id);
    if (!base) return;
    setMoved((previous) =>
      new Map(previous).set(id, {
        x: Math.max(70, Math.min(layout.width - 70, next.x)) - base.x,
        y: Math.max(90, Math.min(layout.height - 84, next.y)) - base.y,
      }),
    );
  };
  const resetView = () => {
    wheelScroll.current = null;
    setZoom(undefined);
    board.current?.scrollTo(0, 0);
  };
  const resetLayout = () => {
    if (pendingClick.current) clearTimeout(pendingClick.current.timer);
    pendingClick.current = null;
    drag.current = null;
    pan.current = null;
    setTraceId(undefined);
    setExpanded(undefined);
    setCollapsed(new Set());
    setMoved(new Map());
    setSelected(undefined);
    setDetailsOpen(false);
    setOff(new Set());
    setSearch("");
    setShowSwitches(false);
    setShowCustomers(false);
    resetView();
  };
  const focusTrace = (id: string) => {
    setTraceId(id);
    setDetailsOpen(false);
    returnFocus.current = board.current;
    resetView();
    if (collapsed.size) {
      const { upstream } = traceConnections(nodes, id);
      setCollapsed(
        (old) =>
          new Set([...old].filter((branch) => !upstream.includes(branch))),
      );
    }
  };
  const openDetails = (
    id: string,
    element: HTMLElement | SVGElement | null,
  ) => {
    setSelected(id);
    returnFocus.current = element;
    setDetailsOpen(true);
  };
  const finishDrag = (event: PointerEvent<SVGGElement>, node: DiagramNode) => {
    if (drag.current?.pointer !== event.pointerId) return;
    const wasMoving = drag.current.moving;
    drag.current = null;
    if (wasMoving || event.type !== "pointerup") return;
    const previous = pendingClick.current;
    if (previous) clearTimeout(previous.timer);
    pendingClick.current = null;
    const target = event.currentTarget;
    if (node.type !== "cabinet" || event.pointerType !== "mouse") {
      openDetails(node.id, target);
    } else if (previous?.id === node.id) {
      focusTrace(node.id);
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    } else {
      // Wait for a second click before mounting the drawer over the canvas.
      pendingClick.current = {
        id: node.id,
        timer: setTimeout(() => {
          pendingClick.current = null;
          openDetails(node.id, target);
        }, doubleClickWindow),
      };
    }
  };
  const countValue = (value: number | null | undefined, hasRow: boolean) =>
    value != null
      ? value.toLocaleString(dir === "rtl" ? "ar" : "en")
      : !hasRow && statsStatus !== "Exhausted"
        ? "…"
        : "—";

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[520px] w-full min-w-0 flex-col gap-3">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Network className="size-5 text-primary" />
            {t("Network diagram")}
          </h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("Browse recorded connections and test a what-if outage.")}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/app/map">
            <MapIcon />
            {t("Network map")}
          </Link>
        </Button>
      </header>

      <section
        className="network-diagram flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border shadow-sm"
        aria-label={t("Network diagram")}
        data-paused={paused}
        data-maximized={maximized}
      >
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-0 flex-1 basis-48">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              className="ps-9"
              ref={searchInput}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && search) {
                  event.preventDefault();
                  setSearch("");
                }
                if (event.key === "Enter" && matches[0]) {
                  openDetails(matches[0].id, searchInput.current);
                  setSearch("");
                }
              }}
              placeholder={t("Search cabinets")}
              aria-label={t("Search cabinets")}
            />
            {search.trim() && (
              <div className="absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-auto rounded-md border bg-popover p-1 shadow-md">
                {matches.slice(0, 12).map((node) => (
                  <button
                    type="button"
                    key={node.id}
                    className="block w-full break-words rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                    onClick={() => {
                      openDetails(node.id, searchInput.current);
                      setSearch("");
                    }}
                  >
                    {node.code} · {node.name}
                  </button>
                ))}
                {!matches.length && (
                  <p className="p-2 text-sm text-muted-foreground">
                    {t("No cabinets match that search.")}
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label={t("Zoom out")}
              disabled={scale <= minZoom}
              onClick={() => setZoom(Math.max(minZoom, scale / 1.25))}
            >
              <Minus />
            </Button>
            <span className="min-w-11 text-center text-xs tabular-nums">
              {new Intl.NumberFormat(dir === "rtl" ? "ar" : "en", {
                style: "percent",
              }).format(scale)}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label={t("Zoom in")}
              disabled={scale >= 2.5}
              onClick={() => setZoom(Math.min(2.5, scale * 1.25))}
            >
              <Plus />
            </Button>
            <Button variant="outline" size="sm" onClick={resetView}>
              <Focus />
              {t("Fit network")}
            </Button>
            <Button
              className="power-flow__motion"
              variant="outline"
              size="icon"
              aria-label={t(paused ? "Play animation" : "Pause animation")}
              title={t(paused ? "Play animation" : "Pause animation")}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play /> : <Pause />}
            </Button>
            <Button variant="ghost" size="sm" onClick={resetLayout}>
              <RotateCcw />
              {t("Reset layout")}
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2 text-xs text-muted-foreground">
          <span role="status">
            {status !== "Exhausted"
              ? t("Loading…")
              : `${cabinetNodes.length} ${t("Cabinets")}`}
          </span>
          <span>
            {t(
              "Click for details. Double-click a cabinet to trace. Scroll to zoom.",
            )}
          </span>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={showSwitches}
              onChange={(event) => setShowSwitches(event.target.checked)}
            />
            {t("Show switch counts")}
          </label>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={showCustomers}
              onChange={(event) => setShowCustomers(event.target.checked)}
            />
            {t("Show customer counts")}
          </label>
          {off.size > 0 && (
            <>
              <span className="font-semibold text-destructive" role="status">
                {t("Simulation active")} ·{" "}
                {cabinetNodes.filter((node) => affected.has(node.id)).length}{" "}
                {t("Cabinets")}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOff(new Set())}
              >
                {t("Reset simulation")}
              </Button>
            </>
          )}
          {expanded && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setExpanded(undefined)}
              >
                {t("Hide devices")}
              </Button>
              {inventory.status === "Exhausted" ? (
                !inventory.results.length && (
                  <span>{t("No connected devices.")}</span>
                )
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={inventory.status !== "CanLoadMore"}
                  onClick={() => inventory.loadMore(24)}
                >
                  {inventory.status.startsWith("Loading")
                    ? t("Loading…")
                    : t("Load more devices")}
                </Button>
              )}
            </>
          )}
        </div>
        {traced && trace && (
          <div
            className="grid gap-2 border-b bg-muted/30 p-3 text-sm"
            aria-label={t("Connection trace")}
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="me-auto flex min-w-0 flex-wrap items-center gap-2">
                <strong className="min-w-0 break-words">
                  {traced.code} · {traced.name || t(typeLabels[traced.type])}
                </strong>
                <StatusBadge status={traced.status ?? "Status unavailable"} />
              </div>
              {traced.cabinetId && expanded !== traced.cabinetId && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setExpanded(traced.cabinetId);
                    setCollapsed(
                      (old) =>
                        new Set([...old].filter((id) => id !== traced.id)),
                    );
                  }}
                >
                  {t("Show connected devices")}
                </Button>
              )}
              {hasChildren.has(traced.id) && (
                <Button
                  size="sm"
                  variant="outline"
                  aria-expanded={!collapsed.has(traced.id)}
                  onClick={() =>
                    setCollapsed((old) => {
                      const next = new Set(old);
                      if (next.has(traced.id)) next.delete(traced.id);
                      else next.add(traced.id);
                      return next;
                    })
                  }
                >
                  {collapsed.has(traced.id) ? <Plus /> : <Minus />}
                  {t(
                    collapsed.has(traced.id)
                      ? "Expand branch"
                      : "Collapse branch",
                  )}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={(event) => openDetails(traced.id, event.currentTarget)}
              >
                {t("Open details")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setTraceId(undefined);
                  resetView();
                  searchInput.current?.focus();
                }}
              >
                {t("Clear trace")}
              </Button>
            </div>
            <div
              className="flex max-h-24 flex-wrap items-center gap-x-3 gap-y-1 overflow-y-auto text-xs"
              aria-live="polite"
            >
              <span className="network-diagram-upstream inline-flex items-center gap-1">
                <ArrowUp className="size-3" />
                {t("Upstream")} · {trace.upstream.length}
              </span>
              {trace.upstream.length > 0 && (
                <ol className="flex flex-wrap gap-1" aria-label={t("Upstream")}>
                  {trace.upstream.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        className="rounded border px-1.5 py-0.5 hover:bg-accent"
                        onClick={(event) =>
                          openDetails(id, event.currentTarget)
                        }
                      >
                        {nodeById.get(id)?.code || nodeById.get(id)?.name}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <span className="network-diagram-downstream inline-flex items-center gap-1">
                <ArrowDown className="size-3" />
                {t("Downstream")} · {trace.downstream.size}
              </span>
            </div>
          </div>
        )}
        <div
          ref={board}
          className="network-diagram-canvas min-h-48 flex-1 basis-0"
          dir="ltr"
          tabIndex={0}
          aria-label={t("Network diagram")}
          onPointerDown={(event) => {
            if (
              event.pointerType !== "mouse" ||
              event.button !== 0 ||
              (event.target instanceof Element &&
                event.target.closest(".network-diagram-node"))
            )
              return;
            const view = event.currentTarget;
            if (
              event.clientX >=
                view.getBoundingClientRect().left + view.clientWidth ||
              event.clientY >=
                view.getBoundingClientRect().top + view.clientHeight
            )
              return;
            view.setPointerCapture(event.pointerId);
            pan.current = {
              pointer: event.pointerId,
              start: { x: event.clientX, y: event.clientY },
              scroll: { x: view.scrollLeft, y: view.scrollTop },
            };
          }}
          onPointerMove={(event) => {
            const active = pan.current;
            if (active?.pointer === event.pointerId)
              event.currentTarget.scrollTo(
                active.scroll.x + active.start.x - event.clientX,
                active.scroll.y + active.start.y - event.clientY,
              );
          }}
          onLostPointerCapture={(event) => {
            if (pan.current?.pointer === event.pointerId) pan.current = null;
          }}
        >
          {nodes.length ? (
            <svg
              className="block max-w-none"
              style={{ marginLeft: insetX(scale), marginTop: insetY(scale) }}
              width={layout.width * scale}
              height={layout.height * scale}
              viewBox={`0 0 ${layout.width} ${layout.height}`}
            >
              <SceneDefinitions prefix={artId} />
              <defs>
                {assetKinds.map((kind) => (
                  <g key={kind} id={`${artId}-${kind}-art`}>
                    <AssetShape shape={kind} prefix={artId} />
                  </g>
                ))}
              </defs>
              <g aria-hidden="true">
                {visibleNodes.map((node) => {
                  const from =
                    node.parent && node.parent !== node.id
                      ? point(node.parent)
                      : undefined;
                  const to = point(node.id);
                  if (!from || !to) return null;
                  const mid = (from.y + to.y) / 2;
                  const direction =
                    node.parent &&
                    upstream.has(node.parent) &&
                    (node.id === traceId || upstream.has(node.id))
                      ? "upstream"
                      : trace?.downstream.has(node.id)
                        ? "downstream"
                        : undefined;
                  const path = `M${from.x} ${from.y}C${from.x} ${mid} ${to.x} ${mid} ${to.x} ${to.y}`;
                  return (
                    <g
                      key={node.id}
                      className="power-flow__feed network-diagram-feed"
                      data-interrupted={affected.has(node.id)}
                      data-trace={direction}
                    >
                      <path className="power-flow__conduit" d={path} />
                      <path className="power-flow__wire" d={path} />
                      {direction && !affected.has(node.id) && (
                        <path
                          className="power-flow__pulse"
                          d={path}
                          pathLength={100}
                        />
                      )}
                    </g>
                  );
                })}
              </g>
              {visibleNodes.map((node) => {
                const position = point(node.id);
                if (!position) return null;
                const recordedStatus = t(node.status ?? "Status unavailable");
                const level = cabinetLevels.get(node.id);
                const stats = node.cabinetId
                  ? statsById.get(node.cabinetId)
                  : undefined;
                const metadata =
                  level === undefined
                    ? []
                    : [
                        `${t("Level")} ${level.toLocaleString(dir === "rtl" ? "ar" : "en")}`,
                        ...(showSwitches
                          ? [
                              `${node.kind === "internet" ? t("Internet cables") : t("Switches")}: ${countValue(node.kind === "internet" ? stats?.internetCount : stats?.switchCount, !!stats)}`,
                            ]
                          : []),
                        ...(showCustomers
                          ? [
                              `${t("Customers")}: ${countValue(stats?.customerCount, !!stats)}`,
                            ]
                          : []),
                      ];
                return (
                  <g
                    key={node.id}
                    className="network-diagram-node"
                    role="button"
                    tabIndex={0}
                    data-kind={node.type}
                    data-affected={affected.has(node.id)}
                    data-off={off.has(node.id)}
                    data-trace={
                      node.id === traceId
                        ? "selected"
                        : upstream.has(node.id)
                          ? "upstream"
                          : trace?.downstream.has(node.id)
                            ? "downstream"
                            : undefined
                    }
                    aria-haspopup="dialog"
                    aria-label={[
                      `${node.serviceLabel ?? t(typeLabels[node.type])}: ${node.code}`,
                      node.name,
                      recordedStatus,
                      ...metadata,
                      affected.has(node.id) && t("Simulation active"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    transform={`translate(${position.x} ${position.y})`}
                    onPointerDown={(event) => {
                      if (event.button !== 0 || drag.current) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      drag.current = {
                        pointer: event.pointerId,
                        start: { x: event.clientX, y: event.clientY },
                        origin: position,
                        moving: false,
                      };
                    }}
                    onPointerMove={(event) => {
                      const active = drag.current;
                      if (active?.pointer !== event.pointerId) return;
                      const dx = event.clientX - active.start.x;
                      const dy = event.clientY - active.start.y;
                      if (!active.moving && Math.hypot(dx, dy) < 5) return;
                      if (pendingClick.current) {
                        clearTimeout(pendingClick.current.timer);
                        pendingClick.current = null;
                      }
                      active.moving = true;
                      move(node.id, {
                        x: active.origin.x + dx / scale,
                        y: active.origin.y + dy / scale,
                      });
                    }}
                    onPointerUp={(event) => finishDrag(event, node)}
                    onPointerCancel={(event) => finishDrag(event, node)}
                    onLostPointerCapture={() => {
                      drag.current = null;
                    }}
                    onClick={(event) => {
                      if (event.detail === 0)
                        openDetails(node.id, event.currentTarget);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openDetails(node.id, event.currentTarget);
                      }
                      const direction = (
                        {
                          ArrowLeft: [-1, 0],
                          ArrowRight: [1, 0],
                          ArrowUp: [0, -1],
                          ArrowDown: [0, 1],
                        } as Record<string, number[]>
                      )[event.key];
                      if (direction) {
                        event.preventDefault();
                        move(node.id, {
                          x: position.x + direction[0] * 14,
                          y: position.y + direction[1] * 14,
                        });
                      }
                    }}
                  >
                    <title>
                      {node.name || node.code} · {recordedStatus}
                    </title>
                    <rect
                      className="network-diagram-hit"
                      x="-65"
                      y="-87"
                      width="130"
                      height={130 + metadata.length * 13}
                      rx="9"
                    />
                    <ellipse
                      className="network-diagram-shadow"
                      cx="5"
                      cy="10"
                      rx="51"
                      ry="13"
                      aria-hidden="true"
                    />
                    <use
                      className="network-diagram-art"
                      href={`#${artId}-${node.type}-art`}
                      transform={`translate(0 ${node.type === "cabinet" ? -5 : -12}) scale(.83)`}
                      aria-hidden="true"
                    />
                    <g
                      className="power-flow__label network-diagram-label"
                      data-status={node.status ?? undefined}
                      aria-hidden="true"
                    >
                      <rect
                        className="network-diagram-node-face"
                        x="-60"
                        y="9"
                        width="120"
                        height={33 + metadata.length * 13}
                        rx="5"
                      />
                      <text x="0" y="23" textAnchor="middle">
                        {(node.code || node.name || "—").slice(0, 11)}
                      </text>
                      <text
                        x="0"
                        y="37"
                        textAnchor="middle"
                        className="network-diagram-status"
                      >
                        {recordedStatus}
                      </text>
                      {metadata.map((label, index) => (
                        <text
                          key={label}
                          x="0"
                          y={50 + index * 13}
                          textAnchor="middle"
                          className="network-diagram-metadata"
                        >
                          {label}
                        </text>
                      ))}
                      <circle
                        className="network-diagram-status-light"
                        cx="39"
                        cy="-22"
                        r={
                          node.status === "offline" ? Math.max(8, 5 / scale) : 5
                        }
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                    {collapsed.has(node.id) && (
                      <text
                        x="49"
                        y="-25"
                        textAnchor="middle"
                        className="network-diagram-code"
                        aria-hidden="true"
                      >
                        +
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              {status === "Exhausted"
                ? t("No cabinets to display.")
                : t("Loading…")}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <i aria-hidden="true" className="power-flow__legend-line" />
            {t("Recorded connection")}
          </span>
          <span className="inline-flex items-center gap-2">
            <i aria-hidden="true" className="power-flow__offline-dot" />
            {t("Offline")}
          </span>
          <span className="inline-flex items-center gap-2">
            <i
              aria-hidden="true"
              className="power-flow__legend-line power-flow__legend-line--off"
            />
            {t("Simulation active")}
          </span>
          <span className="ms-auto">
            {t("Equipment records only. No live telemetry.")}
          </span>
        </div>
      </section>

      <Sheet open={drawerOpen} onOpenChange={setDetailsOpen}>
        {selected && (
          <SheetContent
            side={dir === "rtl" ? "left" : "right"}
            className="w-full gap-2 overflow-auto"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (returnFocus.current?.isConnected
                ? returnFocus.current
                : searchInput.current
              )?.focus();
            }}
          >
            <SheetHeader className="pe-10">
              <SheetDescription>
                {selected.serviceLabel ?? t(typeLabels[selected.type])} ·{" "}
                {selected.code}
              </SheetDescription>
              <SheetTitle className="break-words">
                {selected.name || selected.code}
              </SheetTitle>
            </SheetHeader>
            <div className="grid gap-3 px-4 pb-4 text-sm">
              {selected.status && (
                <div>
                  <StatusBadge status={selected.status} />
                </div>
              )}
              {selected.location && (
                <p className="break-words text-muted-foreground">
                  {selected.location}
                </p>
              )}
              {selected.cabinetId && (
                <dl className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("Level")}
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {cabinetLevels
                        .get(selected.id)
                        ?.toLocaleString(dir === "rtl" ? "ar" : "en") ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {selected.kind === "internet"
                        ? t("Internet cables")
                        : t("Switches")}
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {countValue(
                        selected.kind === "internet"
                          ? selectedStats?.internetCount
                          : selectedStats?.switchCount,
                        !!selectedStats,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {t("Customers")}
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {countValue(
                        selectedStats?.customerCount,
                        !!selectedStats,
                      )}
                    </dd>
                  </div>
                </dl>
              )}
              {selected.parent && nodeById.has(selected.parent) && (
                <Button
                  variant="outline"
                  onClick={() => setSelected(selected.parent)}
                >
                  {t("View connected source")}
                </Button>
              )}
              {selected.cabinetId && (
                <Button
                  variant="outline"
                  onClick={() => focusTrace(selected.id)}
                >
                  {t("Trace connections")}
                </Button>
              )}
              <Button asChild variant="outline">
                <Link to={selected.href}>{t("Open details")}</Link>
              </Button>
              {selected.type !== "customer" && (
                <Button
                  variant={off.has(selected.id) ? "outline" : "destructive"}
                  disabled={status !== "Exhausted"}
                  onClick={() =>
                    setOff((previous) => {
                      const next = new Set(previous);
                      if (next.has(selected.id)) next.delete(selected.id);
                      else next.add(selected.id);
                      return next;
                    })
                  }
                >
                  {off.has(selected.id)
                    ? t("Restore in simulation")
                    : t("Simulate off")}
                </Button>
              )}
              <p className="text-xs text-muted-foreground">
                {t("Equipment records only. No live telemetry.")}
              </p>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </div>
  );
}
