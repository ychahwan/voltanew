export type TopologyView = "vertical" | "horizontal" | "radial";

export type TopologyCabinet = {
  id: string;
  parentId?: string | null;
  code: string;
  name: string;
  status: string;
  kind: string;
  zone?: string | null;
  location?: string | null;
  amperage?: number | null;
  switchCount?: number | null;
  customerCount?: number | null;
};

export type TopologyFilters = {
  status?: string;
  zone?: string;
  kind?: string;
  search?: string;
};

export type TopologyPosition = { x: number; y: number; depth: number };
export type TopologyEdge = { fromId: string; toId: string };
export type TopologyLayout = {
  positions: Map<string, TopologyPosition>;
  edges: TopologyEdge[];
  roots: string[];
  width: number;
  height: number;
  matchingCount: number;
};

/** Preserve readable node size along the primary axis of each flow layout. */
export function getTopologyFitZoom(
  view: TopologyView,
  viewport: { width: number; height: number },
  content: { width: number; height: number },
): number {
  if (!viewport.width || !viewport.height || !content.width || !content.height) return 1;
  const widthFit = (viewport.width - 48) / content.width;
  const heightFit = (viewport.height - 48) / content.height;
  const fit = view === "horizontal" ? widthFit : view === "vertical" ? heightFit : Math.min(widthFit, heightFit);
  return Math.max(view === "radial" ? 0.38 : 0.22, Math.min(1.35, fit));
}

/** Resolve the selected cabinet plus its recorded ancestors and descendants. */
export function getRelatedCabinetIds(cabinets: TopologyCabinet[], selectedId: string | null): Set<string> {
  if (!selectedId) return new Set();
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));
  if (!byId.has(selectedId)) return new Set();
  const children = new Map<string, string[]>();
  for (const cabinet of cabinets) {
    if (!cabinet.parentId || !byId.has(cabinet.parentId)) continue;
    const list = children.get(cabinet.parentId) ?? [];
    list.push(cabinet.id);
    children.set(cabinet.parentId, list);
  }
  const related = new Set([selectedId]);
  let parentId = byId.get(selectedId)?.parentId;
  while (parentId && byId.has(parentId) && !related.has(parentId)) {
    related.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  const pending = [selectedId];
  while (pending.length) {
    const current = pending.pop()!;
    for (const childId of children.get(current) ?? []) {
      if (related.has(childId)) continue;
      related.add(childId);
      pending.push(childId);
    }
  }
  return related;
}

export function getTopologyNodeScale(amperage: number | null | undefined, maxAmperage: number): number {
  const safeAmperage = typeof amperage === "number" && Number.isFinite(amperage)
    ? Math.max(0, amperage)
    : 0;
  return 0.82 + 0.36 * Math.sqrt(safeAmperage / Math.max(1, maxAmperage));
}

const CARD_W = 176;
const CARD_H = 78;
const H_GAP = 42;
const V_GAP = 66;
const RADIAL_GAP = 210;
const RADIAL_NODE_SPACING = 190;
const RADIAL_RING_GAP = 180;
const MARGIN = 56;

/** Build a filtered forest and lay it out without dropping ancestors of matches. */
export function buildTopologyLayout(
  cabinets: TopologyCabinet[],
  view: TopologyView,
  expandedIds: ReadonlySet<string>,
  filters: TopologyFilters = {},
): TopologyLayout {
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));
  const children = new Map<string, TopologyCabinet[]>();
  for (const cabinet of cabinets) {
    if (!cabinet.parentId || !byId.has(cabinet.parentId)) continue;
    const list = children.get(cabinet.parentId) ?? [];
    list.push(cabinet);
    children.set(cabinet.parentId, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.code.localeCompare(b.code));

  const query = filters.search?.trim().toLowerCase() ?? "";
  const matches = (cabinet: TopologyCabinet) => {
    if (filters.status && filters.status !== "all" && cabinet.status !== filters.status) return false;
    if (filters.zone && filters.zone !== "all" && cabinet.zone !== filters.zone) return false;
    if (filters.kind && filters.kind !== "all" && cabinet.kind !== filters.kind) return false;
    if (!query) return true;
    return [cabinet.code, cabinet.name, cabinet.zone ?? "", cabinet.location ?? ""]
      .some((value) => value.toLowerCase().includes(query));
  };

  // Preserve ancestors of matching nodes so filters/search never sever the
  // visible feed path. A visited set also makes malformed cycles fail closed.
  const included = new Set<string>();
  const subtreeMemo = new Map<string, boolean>();
  const subtreeMatches = (id: string, visiting = new Set<string>()): boolean => {
    if (subtreeMemo.has(id)) return subtreeMemo.get(id)!;
    if (visiting.has(id)) return false;
    const cabinet = byId.get(id);
    if (!cabinet) return false;
    const next = new Set(visiting).add(id);
    const found = matches(cabinet) || (children.get(id) ?? []).some((child) => subtreeMatches(child.id, next));
    subtreeMemo.set(id, found);
    return found;
  };
  for (const cabinet of cabinets) {
    if (!matches(cabinet)) continue;
    included.add(cabinet.id);
    let parentId = cabinet.parentId;
    const seen = new Set([cabinet.id]);
    while (parentId && byId.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      included.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
  }
  // With no filters every cabinet is in scope; with no matches, show an empty diagram.
  if (!filters.status && !filters.zone && !filters.kind && !query) {
    cabinets.forEach((cabinet) => included.add(cabinet.id));
  }
  const roots = cabinets.filter((cabinet) => included.has(cabinet.id) && (!cabinet.parentId || !included.has(cabinet.parentId)))
    .sort((a, b) => a.code.localeCompare(b.code));
  const shownChildren = (cabinet: TopologyCabinet) => (children.get(cabinet.id) ?? []).filter((child) => included.has(child.id));
  const hasFilter = !!query || (!!filters.status && filters.status !== "all") || (!!filters.zone && filters.zone !== "all") || (!!filters.kind && filters.kind !== "all");
  const expanded = (cabinet: TopologyCabinet) => expandedIds.has(cabinet.id) || (hasFilter && shownChildren(cabinet).some((child) => subtreeMatches(child.id)));
  const visible = new Set<string>();
  const edges: TopologyEdge[] = [];
  const addVisible = (cabinet: TopologyCabinet, path = new Set<string>()) => {
    if (path.has(cabinet.id)) return;
    visible.add(cabinet.id);
    const nextPath = new Set(path).add(cabinet.id);
    if (!expanded(cabinet)) return;
    for (const child of shownChildren(cabinet)) {
      edges.push({ fromId: cabinet.id, toId: child.id });
      addVisible(child, nextPath);
    }
  };
  roots.forEach((root) => addVisible(root));

  const positions = new Map<string, TopologyPosition>();
  let width = CARD_W + MARGIN * 2;
  let height = CARD_H + MARGIN * 2;
  if (view === "vertical") {
    let leafX = 0;
    let maxDepth = 0;
    const place = (cabinet: TopologyCabinet, depth: number): number => {
      maxDepth = Math.max(maxDepth, depth);
      const kids = expanded(cabinet) ? shownChildren(cabinet).filter((child) => visible.has(child.id)) : [];
      let centerX: number;
      if (kids.length) {
        const centers = kids.map((child) => place(child, depth + 1));
        centerX = (centers[0] + centers[centers.length - 1]) / 2;
      } else {
        centerX = leafX + CARD_W / 2;
        leafX += CARD_W + H_GAP;
      }
      positions.set(cabinet.id, { x: centerX - CARD_W / 2 + MARGIN, y: MARGIN + depth * (CARD_H + V_GAP), depth });
      return centerX;
    };
    roots.filter((root) => visible.has(root.id)).forEach((root) => { place(root, 0); leafX += H_GAP; });
    width = Math.max(CARD_W + MARGIN * 2, leafX - H_GAP + MARGIN * 2);
    height = MARGIN * 2 + maxDepth * (CARD_H + V_GAP) + CARD_H;
  } else if (view === "horizontal") {
    let leafY = 0;
    let maxDepth = 0;
    const place = (cabinet: TopologyCabinet, depth: number): number => {
      maxDepth = Math.max(maxDepth, depth);
      const kids = expanded(cabinet) ? shownChildren(cabinet).filter((child) => visible.has(child.id)) : [];
      let centerY: number;
      if (kids.length) {
        const centers = kids.map((child) => place(child, depth + 1));
        centerY = (centers[0] + centers[centers.length - 1]) / 2;
      } else {
        centerY = leafY + CARD_H / 2;
        leafY += CARD_H + V_GAP;
      }
      positions.set(cabinet.id, { x: MARGIN + depth * (CARD_W + H_GAP), y: centerY - CARD_H / 2 + MARGIN, depth });
      return centerY;
    };
    roots.filter((root) => visible.has(root.id)).forEach((root) => { place(root, 0); leafY += V_GAP; });
    width = MARGIN * 2 + maxDepth * (CARD_W + H_GAP) + CARD_W;
    height = Math.max(CARD_H + MARGIN * 2, leafY - V_GAP + MARGIN * 2);
  } else {
    const centerX = MARGIN + RADIAL_GAP * Math.max(1, maxVisibleDepth(roots, shownChildren, visible, expanded));
    const centerY = centerX;
    const spanFor = (cabinet: TopologyCabinet, path = new Set<string>()): number => {
      if (path.has(cabinet.id) || !expanded(cabinet)) return 1;
      const next = new Set(path).add(cabinet.id);
      const childrenHere = shownChildren(cabinet).filter((child) => visible.has(child.id));
      return childrenHere.length ? childrenHere.reduce((sum, child) => sum + spanFor(child, next), 0) : 1;
    };
    const visibleRoots = roots.filter((root) => visible.has(root.id));
    const rootTotal = visibleRoots.reduce((n, root) => n + spanFor(root), 0) || 1;
    const anglesByDepth: number[][] = [];
    const anglesById = new Map<string, number>();
    const assignAngles = (cabinet: TopologyCabinet, depth: number, start: number, end: number, path = new Set<string>()) => {
      if (path.has(cabinet.id)) return;
      const angle = (start + end) / 2;
      anglesById.set(cabinet.id, angle);
      (anglesByDepth[depth] ??= []).push(angle);
      const nextPath = new Set(path).add(cabinet.id);
      const kids = expanded(cabinet) ? shownChildren(cabinet).filter((child) => visible.has(child.id)) : [];
      const total = kids.reduce((sum, child) => sum + spanFor(child), 0) || 1;
      let cursor = start;
      for (const child of kids) {
        const childEnd = cursor + ((end - start) * spanFor(child)) / total;
        assignAngles(child, depth + 1, cursor, childEnd, nextPath);
        cursor = childEnd;
      }
    };
    let angle = -Math.PI / 2;
    for (const root of visibleRoots) {
      const rootSpan = (2 * Math.PI * spanFor(root)) / rootTotal;
      assignAngles(root, 0, angle, angle + rootSpan);
      angle += rootSpan;
    }
    const ringRadii: number[] = [];
    anglesByDepth.forEach((angles, depth) => {
      const sorted = angles.map((value) => ((value % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
      let minAngle = 2 * Math.PI;
      for (let index = 0; index < sorted.length; index += 1) {
        const next = sorted[(index + 1) % sorted.length] + (index === sorted.length - 1 ? 2 * Math.PI : 0);
        minAngle = Math.min(minAngle, next - sorted[index]);
      }
      const nodeSpacingRadius = sorted.length > 1
        ? RADIAL_NODE_SPACING / (2 * Math.sin(Math.max(0.001, minAngle) / 2))
        : 0;
      const minRadius = depth === 0 ? RADIAL_GAP * 0.45 : (ringRadii[depth - 1] ?? 0) + RADIAL_RING_GAP;
      ringRadii[depth] = Math.max(minRadius, nodeSpacingRadius);
    });
    const place = (cabinet: TopologyCabinet, depth: number, path = new Set<string>()) => {
      if (path.has(cabinet.id)) return;
      const radius = ringRadii[depth] ?? RADIAL_GAP * (depth + 0.45);
      const a = anglesById.get(cabinet.id) ?? 0;
      positions.set(cabinet.id, { x: centerX + radius * Math.cos(a) - CARD_W / 2, y: centerY + radius * Math.sin(a) - CARD_H / 2, depth });
      const nextPath = new Set(path).add(cabinet.id);
      const kids = expanded(cabinet) ? shownChildren(cabinet).filter((child) => visible.has(child.id)) : [];
      for (const child of kids) place(child, depth + 1, nextPath);
    };
    for (const root of visibleRoots) place(root, 0);
    const radius = (ringRadii[ringRadii.length - 1] ?? RADIAL_GAP) + RADIAL_RING_GAP;
    width = height = 2 * radius + MARGIN * 2;
    // Shift radial coordinates so every node stays inside the SVG canvas.
    for (const [id, point] of positions) positions.set(id, { ...point, x: point.x - centerX + radius + MARGIN, y: point.y - centerY + radius + MARGIN });
  }

  return { positions, edges, roots: roots.map((root) => root.id), width, height, matchingCount: cabinets.filter(matches).length };
}

function maxVisibleDepth(
  roots: TopologyCabinet[],
  children: (cabinet: TopologyCabinet) => TopologyCabinet[],
  visible: ReadonlySet<string>,
  expanded: (cabinet: TopologyCabinet) => boolean,
): number {
  const walk = (cabinet: TopologyCabinet, depth: number, path: Set<string>): number => {
    if (path.has(cabinet.id) || !expanded(cabinet)) return depth;
    const next = new Set(path).add(cabinet.id);
    return Math.max(depth, ...children(cabinet).filter((child) => visible.has(child.id)).map((child) => walk(child, depth + 1, next)));
  };
  return Math.max(0, ...roots.map((root) => walk(root, 0, new Set())));
}
