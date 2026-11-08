import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChevronDown, ChevronRight, Hand, Maximize2, Minimize2, Minus, Plus, RotateCcw, SearchCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLanguage } from "@/lib/i18n";
import { buildTopologyLayout, getRelatedCabinetIds, getTopologyFitZoom, getTopologyNodeScale, type TopologyCabinet, type TopologyFilters, type TopologyView } from "@/lib/network-topology-layout";

const STATUS_COLORS: Record<string, string> = {
  operational: "#14845d",
  maintenance: "#d18b20",
  offline: "#c33f4b",
};
const STATUS_TEXT: Record<string, string> = {
  operational: "text-emerald-700 dark:text-emerald-300",
  maintenance: "text-amber-700 dark:text-amber-300",
  offline: "text-rose-700 dark:text-rose-300",
};
const VIEW_LABELS: Record<TopologyView, string> = {
  vertical: "Vertical flow",
  radial: "Spider view",
  horizontal: "Horizontal flow",
};

type Offset = { x: number; y: number };

export function NetworkTopologyExplorer({
  cabinets,
  filters,
  view,
  selectedId,
  onSelect,
  onOpenCabinet,
}: {
  cabinets: TopologyCabinet[];
  filters: TopologyFilters;
  view: TopologyView;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenCabinet: (id: string) => void;
}) {
  const { t } = useLanguage();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [offsets, setOffsets] = useState<Record<string, Offset>>({});
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [panOffset, setPanOffset] = useState<Offset>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const diagramRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef(viewport);
  const didInitialFitRef = useRef(false);
  const dragRef = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const layout = useMemo(
    () => buildTopologyLayout(cabinets, view, expandedIds, filters),
    [cabinets, expandedIds, filters, view],
  );
  const layoutRef = useRef(layout);
  const viewRef = useRef(view);
  const byId = useMemo(() => new Map(cabinets.map((cabinet) => [cabinet.id, cabinet])), [cabinets]);
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const relatedIds = useMemo(() => getRelatedCabinetIds(cabinets, selectedId), [cabinets, selectedId]);
  const parentById = useMemo(() => {
    const parents = new Map<string, TopologyCabinet>();
    for (const cabinet of cabinets) if (cabinet.parentId) {
      const parent = byId.get(cabinet.parentId);
      if (parent) parents.set(cabinet.id, parent);
    }
    return parents;
  }, [byId, cabinets]);
  const upstream = useMemo(() => {
    const result: TopologyCabinet[] = [];
    let current = selected;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = parentById.get(current.id);
      if (!parent) break;
      result.unshift(parent);
      current = parent;
    }
    return result;
  }, [parentById, selected]);
  const downstream = useMemo(
    () => selected ? cabinets.filter((cabinet) => cabinet.parentId === selected.id).sort((a, b) => a.code.localeCompare(b.code)) : [],
    [cabinets, selected],
  );
  const maxAmperage = Math.max(1, ...cabinets.map((cabinet) =>
    typeof cabinet.amperage === "number" && Number.isFinite(cabinet.amperage)
      ? Math.max(0, cabinet.amperage)
      : 0,
  ));

  useEffect(() => {
    viewportRef.current = viewport;
    layoutRef.current = layout;
    viewRef.current = view;
  }, [layout, view, viewport]);

  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const nextViewport = { width: entry.contentRect.width, height: entry.contentRect.height };
      viewportRef.current = nextViewport;
      setViewport(nextViewport);
      if (!didInitialFitRef.current && nextViewport.width > 0 && nextViewport.height > 0) {
        setZoom(getTopologyFitZoom(viewRef.current, nextViewport, layoutRef.current));
        didInitialFitRef.current = true;
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fitToScreen = useCallback(() => {
    const currentViewport = viewportRef.current;
    const currentLayout = layoutRef.current;
    if (!currentViewport.width || !currentViewport.height || !currentLayout.positions.size) {
      setZoom(1);
      return;
    }
    setZoom(getTopologyFitZoom(viewRef.current, currentViewport, currentLayout));
    if (canvasRef.current) {
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(fitToScreen);
    return () => window.cancelAnimationFrame(frame);
  }, [fitToScreen, view, layout.width, layout.height, layout.positions.size]);

  useEffect(() => {
    let frame = 0;
    const updateFullscreen = () => {
      setIsFullscreen(document.fullscreenElement === diagramRef.current);
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(fitToScreen);
      });
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("fullscreenchange", updateFullscreen);
    };
  }, [fitToScreen]);

  const toggleFullscreen = async () => {
    const diagram = diagramRef.current;
    if (!diagram) return;
    try {
      if (document.fullscreenElement === diagram) await document.exitFullscreen();
      else await diagram.requestFullscreen();
    } catch {
      // Fullscreen can be unavailable in embedded or permission-restricted browsers.
    }
  };

  const visibleCabinets = useMemo(
    () => cabinets.filter((cabinet) => layout.positions.has(cabinet.id)),
    [cabinets, layout.positions],
  );
  const bounds = useMemo(() => {
    let minX = 0;
    let minY = 0;
    let maxX = layout.width;
    let maxY = layout.height;
    for (const [id, point] of layout.positions) {
      const offset = offsets[id] ?? { x: 0, y: 0 };
      minX = Math.min(minX, point.x + offset.x - 24);
      minY = Math.min(minY, point.y + offset.y - 24);
      maxX = Math.max(maxX, point.x + offset.x + 210);
      maxY = Math.max(maxY, point.y + offset.y + 112);
    }
    const xShift = minX < 0 ? -minX : 0;
    const yShift = minY < 0 ? -minY : 0;
    return { minX, minY, width: maxX - minX, height: maxY - minY, xShift, yShift };
  }, [layout.height, layout.positions, layout.width, offsets]);
  const positionOf = (id: string) => {
    const position = layout.positions.get(id);
    if (!position) return null;
    const offset = offsets[id] ?? { x: 0, y: 0 };
    return { x: position.x + offset.x + bounds.xShift, y: position.y + offset.y + bounds.yShift };
  };
  const allExpandable = cabinets.filter((cabinet) => cabinets.some((child) => child.parentId === cabinet.id));

  const toggleExpanded = (id: string) => setExpandedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const expandPath = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      let parentId = byId.get(id)?.parentId;
      const seen = new Set([id]);
      while (parentId && byId.has(parentId) && !seen.has(parentId)) {
        seen.add(parentId);
        next.add(parentId);
        parentId = byId.get(parentId)?.parentId;
      }
      return next;
    });
  };
  const beginDrag = (event: React.PointerEvent<SVGGElement>, id: string) => {
    if (panMode || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id, x: event.clientX, y: event.clientY, moved: false };
  };
  const beginPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!panMode || event.button !== 0 || !canvasRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    setIsPanning(true);
  };
  const movePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    pan.x = event.clientX;
    pan.y = event.clientY;
    setPanOffset((current) => ({ x: current.x + dx, y: current.y + dy }));
  };
  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!panRef.current || panRef.current.pointerId !== event.pointerId) return;
    panRef.current = null;
    setIsPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const togglePanMode = () => {
    if (!panMode && canvasRef.current) {
      const { scrollLeft, scrollTop } = canvasRef.current;
      if (scrollLeft || scrollTop) setPanOffset((current) => ({ x: current.x - scrollLeft, y: current.y - scrollTop }));
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
    setPanMode((active) => !active);
  };
  const moveDrag = (event: React.PointerEvent<SVGGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) < 2) return;
    drag.moved = true;
    suppressClickRef.current = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setOffsets((current) => ({
      ...current,
      [drag.id]: {
        x: (current[drag.id]?.x ?? 0) + dx / zoom,
        y: (current[drag.id]?.y ?? 0) + dy / zoom,
      },
    }));
  };

  const statusDot = (status: string) => (
    <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[status] ?? "#64748b" }} />
  );
  const label = (status: string) => t(status === "operational" ? "Operational" : status === "maintenance" ? "Maintenance" : status === "offline" ? "Offline" : status);
  const fontScale = Math.max(0.7, Math.min(1, zoom));

  return (
    <Card ref={diagramRef} className={`card-layered min-w-0 w-full max-w-full overflow-hidden ${isFullscreen ? "gap-0 rounded-none border-0 bg-background py-0" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">{t(VIEW_LABELS[view])}</h2>
          <p className="text-xs text-muted-foreground">{t("Select to trace the feed. Double-click a cabinet to open its full details. Drag a cabinet to reposition it.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setExpandedIds(new Set(allExpandable.map((cabinet) => cabinet.id)))}>
            {t("Expand all")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setExpandedIds(new Set())}>
            {t("Collapse all")}
          </Button>
          <Button size="sm" variant={panMode ? "secondary" : "outline"} aria-pressed={panMode} title={t("Drag the canvas to pan the diagram")} onClick={togglePanMode}>
            <Hand className="size-4" />{t(panMode ? "Pan active" : "Pan canvas")}
          </Button>
          <Button size="icon" variant="outline" aria-label={t("Zoom out")} onClick={() => setZoom((value) => Math.max(0.22, value - 0.12))}>
            <Minus className="size-4" />
          </Button>
          <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
          <Button size="icon" variant="outline" aria-label={t("Zoom in")} onClick={() => setZoom((value) => Math.min(1.8, value + 0.12))}>
            <Plus className="size-4" />
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setPanOffset({ x: 0, y: 0 }); fitToScreen(); }}>{t("Fit screen")}</Button>
          <Button size="icon" variant="outline" aria-label={t(isFullscreen ? "Exit fullscreen" : "Fullscreen diagram")} title={t(isFullscreen ? "Exit fullscreen" : "Fullscreen diagram")} onClick={toggleFullscreen}>
            {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
          {selected && <Button size="sm" variant={inspectorOpen ? "secondary" : "outline"} onClick={() => setInspectorOpen((open) => !open)}>{t(inspectorOpen ? "Hide details" : "Cabinet details")}</Button>}
          {Object.keys(offsets).length > 0 && <Button size="icon" variant="ghost" aria-label={t("Reset positions")} onClick={() => setOffsets({})}><RotateCcw className="size-4" /></Button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs sm:px-4">
        {[
          ["operational", t("Operational")],
          ["maintenance", t("Maintenance")],
          ["offline", t("Offline")],
        ].map(([status, text]) => (
          <span key={status} className={`inline-flex items-center gap-1.5 ${STATUS_TEXT[status]}`}>
            {statusDot(status)}{text}
          </span>
        ))}
        <span className="mx-1 text-muted-foreground">·</span>
        <span className="inline-flex items-center gap-1 text-muted-foreground"><ArrowDown className="size-3" />{t("Recorded feed direction")}</span>
        <span className="ms-auto text-muted-foreground">{layout.matchingCount} {t("matching cabinets")} · {layout.positions.size} {t("visible")}</span>
      </div>

      <div className="relative">
        <div ref={canvasRef} className={`w-full min-w-0 ${panMode ? "overflow-hidden" : "overflow-auto"} overscroll-contain bg-muted/20 ${panMode ? (isPanning ? "cursor-grabbing" : "cursor-grab") : ""} ${isFullscreen ? "h-[calc(100vh-11rem)] min-h-[360px]" : "h-[min(68vh,720px)] min-h-[360px]"}`} aria-label={t("Cabinet feed diagram")}
          onPointerDown={beginPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
          style={{ backgroundImage: "radial-gradient(var(--border) 0.7px, transparent 0.7px)", backgroundSize: "18px 18px", touchAction: panMode ? "none" : "pan-x pan-y" }}>
          {layout.positions.size === 0 ? (
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <SearchCheck className="size-7" />
              {t("No cabinets match these filters.")}
            </div>
          ) : (
            <svg width={Math.max(420, bounds.width * zoom)} height={Math.max(360, bounds.height * zoom)} viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`} role="group" aria-label={t("Recorded cabinet feed hierarchy")}
              style={{ marginInline: Math.max(0, (viewport.width - Math.max(420, bounds.width * zoom)) / 2), transform: `translate(${panOffset.x}px, ${panOffset.y}px)`, transformOrigin: "0 0" }}
              className="shrink-0 select-none">
              <defs>
                <marker id="network-topology-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" className="text-primary" />
                </marker>
              </defs>
              {layout.edges.map((edge) => {
                const from = positionOf(edge.fromId);
                const to = positionOf(edge.toId);
                if (!from || !to) return null;
                const vertical = view === "vertical";
                const radial = view === "radial";
                const path = radial
                  ? `M ${from.x + 88} ${from.y + 39} L ${to.x + 88} ${to.y + 39}`
                  : vertical
                    ? `M ${from.x + 88} ${from.y + 78} C ${from.x + 88} ${(from.y + to.y) / 2} ${to.x + 88} ${(from.y + to.y) / 2} ${to.x + 88} ${to.y}`
                    : `M ${from.x + 176} ${from.y + 39} C ${(from.x + to.x) / 2} ${from.y + 39} ${(from.x + to.x) / 2} ${to.y + 39} ${to.x} ${to.y + 39}`;
                const parent = byId.get(edge.fromId);
                const child = byId.get(edge.toId);
                const degraded = parent?.status !== "operational" || child?.status !== "operational";
                const isRelated = !selectedId || (relatedIds.has(edge.fromId) && relatedIds.has(edge.toId));
                return <path key={`${edge.fromId}:${edge.toId}`} d={path} fill="none" stroke={degraded ? "#d18b20" : "#5668e8"} strokeWidth={isRelated ? 2.8 : 1.4} strokeDasharray="7 5" markerEnd="url(#network-topology-arrow)" vectorEffect="non-scaling-stroke" opacity={isRelated ? 0.95 : 0.16}><title>{`${parent?.code ?? ""} → ${child?.code ?? ""}${degraded ? ` · ${t("Degraded feed")}` : ""}`}</title></path>;
              })}
              {visibleCabinets.map((cabinet) => {
                const point = positionOf(cabinet.id);
                if (!point) return null;
                const selectedNode = selectedId === cabinet.id;
                const isRelated = !selectedId || relatedIds.has(cabinet.id);
                const childrenCount = cabinets.filter((item) => item.parentId === cabinet.id).length;
                const isExpanded = expandedIds.has(cabinet.id) || layout.edges.some((edge) => edge.fromId === cabinet.id);
                const nodeScale = getTopologyNodeScale(cabinet.amperage, maxAmperage);
                const radial = view === "radial";
                const fill = cabinet.status === "operational" ? "#14845d" : cabinet.status === "maintenance" ? "#d18b20" : "#c33f4b";
                return (
                  <g key={cabinet.id} transform={`translate(${point.x + 88} ${point.y + 39}) scale(${nodeScale}) translate(-88 -39)`}
                    opacity={isRelated ? 1 : 0.24}
                    onPointerDown={(event) => beginDrag(event, cabinet.id)}
                    onPointerMove={moveDrag}
                    onPointerUp={() => { dragRef.current = null; window.setTimeout(() => { suppressClickRef.current = false; }, 0); }}
                    onPointerCancel={() => { dragRef.current = null; }}
                    onClick={() => {
                      if (panMode) return;
                      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                      onSelect(cabinet.id);
                      if (view === "radial" && childrenCount > 0) toggleExpanded(cabinet.id);
                      if (view === "radial") setInspectorOpen(true);
                    }}
                    onDoubleClick={() => onOpenCabinet(cabinet.id)}
                    tabIndex={0} role="button" aria-label={`${cabinet.code}, ${label(cabinet.status)}. ${cabinet.switchCount ?? 0} switches, ${cabinet.customerCount ?? 0} linked clients.`}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelect(cabinet.id);
                        if (view === "radial" && childrenCount > 0) toggleExpanded(cabinet.id);
                        if (view === "radial") setInspectorOpen(true);
                      }
                      if (event.key === "Enter" && event.detail === 2) onOpenCabinet(cabinet.id);
                    }}
                    className="cursor-grab active:cursor-grabbing focus:outline-none">
                    <title>{`${cabinet.code} · ${cabinet.name} · ${label(cabinet.status)} · ${cabinet.switchCount ?? 0} switches · ${cabinet.customerCount ?? 0} linked clients`}</title>
                    {radial ? (
                      <>
                        <circle cx="88" cy="35" r="22" fill={fill} stroke={selectedNode ? "#4659d6" : "var(--card)"} strokeWidth={selectedNode ? 4 : 2.5} />
                        <text x="88" y="39" textAnchor="middle" fill="white" fontSize={Math.min(22, 11 / zoom)} fontWeight="700">{cabinet.code.slice(-3)}</text>
                        <text x="88" y="72" textAnchor="middle" fill="var(--foreground)" fontSize={Math.min(12 * Math.max(1, 1 / zoom), 120 / (0.6 * cabinet.code.length))} fontWeight="700">{cabinet.code}</text>
                        {childrenCount > 0 && (
                          <g role="button" tabIndex={0}
                            aria-expanded={isExpanded}
                            aria-label={t(isExpanded ? "Collapse {code} branch" : "Expand {code} branch", { code: cabinet.code })}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => { event.stopPropagation(); toggleExpanded(cabinet.id); }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault(); event.stopPropagation(); toggleExpanded(cabinet.id);
                              }
                            }}
                            className="cursor-pointer">
                            <rect x="111" y="4" width="34" height="19" rx="9.5" fill="var(--background)" stroke="var(--primary)" strokeWidth="1.3" />
                            <text x="128" y="17" textAnchor="middle" fill="var(--primary)" fontSize="9" fontWeight="700">{isExpanded ? "−" : `+${childrenCount}`}</text>
                          </g>
                        )}
                      </>
                    ) : (
                      <>
                        <rect x="0" y="0" width="176" height="78" rx="11" fill="var(--card)" stroke={selectedNode ? "#5668e8" : "var(--border)"} strokeWidth={selectedNode ? 3 : 1.5} />
                        <rect x="0" y="0" width="5" height="78" rx="2.5" fill={fill} />
                        <circle cx="18" cy="20" r="4.5" fill={fill} />
                        <text x="31" y="24" fill="var(--foreground)" fontSize={13 * fontScale} fontWeight="700">{cabinet.code}</text>
                        <text x="14" y="44" fill="var(--muted-foreground)" fontSize={10.5 * fontScale}>{cabinet.name.slice(0, 23)}</text>
                        <text x="14" y="64" fill="var(--muted-foreground)" fontSize={10 * fontScale}>{cabinet.switchCount ?? 0} {t("switches")} · {cabinet.customerCount ?? 0} {t("clients").toLowerCase()}</text>
                        {childrenCount > 0 && (
                          <g role="button" tabIndex={0} aria-label={t(isExpanded ? "Collapse {code} branch" : "Expand {code} branch", { code: cabinet.code })}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => { event.stopPropagation(); toggleExpanded(cabinet.id); }}
                            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); toggleExpanded(cabinet.id); } }}
                            className="cursor-pointer">
                            <rect x="137" y="67" width="36" height="22" rx="11" fill="var(--background)" stroke="var(--primary)" strokeWidth="1.4" />
                            <text x="155" y="82" textAnchor="middle" fill="var(--primary)" fontSize="10" fontWeight="700">{isExpanded ? "−" : `+${childrenCount}`}</text>
                          </g>
                        )}
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {selected && (
        <aside className={`absolute end-3 top-3 z-20 max-h-[calc(100%-1.5rem)] w-[min(18rem,calc(100vw-6rem))] overflow-y-auto rounded-xl border bg-background shadow-2xl transition-transform duration-200 ${inspectorOpen ? "translate-x-0" : "translate-x-[calc(100%+1rem)]"}`} aria-hidden={!inspectorOpen}>
            <div className="flex items-start justify-between gap-3 border-b p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{selected.name}</h3><Badge variant="outline" className="font-mono">{selected.code}</Badge></div>
                <p className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${STATUS_TEXT[selected.status] ?? "text-muted-foreground"}`}>{statusDot(selected.status)}{label(selected.status)}{selected.zone ? ` · ${selected.zone}` : ""}</p>
              </div>
              <Button size="icon" variant="ghost" aria-label={t("Close details")} onClick={() => setInspectorOpen(false)}><ChevronRight className="size-4" /></Button>
            </div>
            <div className="grid grid-cols-2 gap-2 p-4">
              <Metric label={t("Switches")} value={selected.switchCount} />
              <Metric label={t("Linked clients")} value={selected.customerCount} />
              <Metric label={t("Rated capacity")} value={selected.amperage} suffix=" A" />
              <Metric label={t("Direct downstream")} value={downstream.length} />
            </div>
            <section className="px-4 pb-4">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Connected from · upstream")}</h4>
              {upstream.length ? upstream.slice().reverse().map((parent) => <Relation key={parent.id} cabinet={parent} direction="upstream" onSelect={(id) => { onSelect(id); expandPath(id); }} />) : <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t("This cabinet is a network root.")}</p>}
              <h4 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Connected cabinets · downstream")}</h4>
              {downstream.length ? downstream.map((child) => <Relation key={child.id} cabinet={child} direction="downstream" onSelect={(id) => { onSelect(id); expandPath(id); }} />) : <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t("No downstream cabinets are linked.")}</p>}
            </section>
            <p className="border-t bg-background p-3 text-xs text-muted-foreground">{t("This diagram shows saved cabinet hierarchy, not live electrical supply.")}</p>
          </aside>
        )}
      </div>
      <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-xs text-muted-foreground sm:px-4">
        <span>{t(panMode ? "Pan mode is active. Drag anywhere in the diagram to move it; turn pan mode off to drag cabinets." : "Drag to arrange nodes; use Expand/Collapse to explore branches. Saved order is not changed.")}</span>
        <span className="inline-flex items-center gap-1.5">{view === "vertical" ? <ArrowDown className="size-3.5" /> : view === "horizontal" ? <ArrowRight className="size-3.5" /> : <ArrowUp className="size-3.5" />}{t("Flow follows saved parent → child links")}</span>
      </CardContent>
    </Card>
  );
}

function Metric({ label, value, suffix = "" }: { label: string; value?: number | null; suffix?: string }) {
  return <div className="rounded-lg border bg-muted/20 p-3"><span className="block text-xs text-muted-foreground">{label}</span><strong className="mt-1 block tabular-nums">{value == null ? "—" : `${Math.round(value).toLocaleString()}${suffix}`}</strong></div>;
}

function Relation({ cabinet, direction, onSelect }: { cabinet: TopologyCabinet; direction: "upstream" | "downstream"; onSelect: (id: string) => void }) {
  const { t } = useLanguage();
  return <button type="button" onClick={() => onSelect(cabinet.id)} className="mb-2 flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-start text-sm transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[cabinet.status] ?? "#64748b" }} />
    <span className="min-w-0 flex-1"><span className="block truncate font-mono font-semibold">{cabinet.code}</span><span className="block truncate text-xs text-muted-foreground">{t(direction === "upstream" ? "Upstream cabinet" : "Downstream cabinet")} · {cabinet.name}</span></span>
    {direction === "upstream" ? <ArrowUp className="size-3.5 text-muted-foreground" /> : <ChevronDown className="size-3.5 text-muted-foreground" />}
  </button>;
}
