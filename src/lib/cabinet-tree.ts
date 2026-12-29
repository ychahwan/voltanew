/**
 * Pure layout model for the cabinet topology tree (react-d3-tree rendering
 * lives in components/CabinetTree.tsx). Kept dependency-free so it can be
 * unit tested.
 *
 * Conventions (org-chart interaction patterns):
 * - A multi-root forest is anchored under a virtual "GRID" node, because
 *   react-d3-tree only lays out `data[0]`. A single root renders directly.
 * - Children lists are truncated at TRUNCATE_N with a synthetic "+N more"
 *   node unless the parent is expanded or fully collapsed.
 * - Alerts roll up through the whole ancestry, so a collapsed branch can
 *   never hide a not-functioning cabinet or switch deeper inside it.
 */

export type TreeCabinet = {
  _id: string;
  kind: "tv" | "electricity" | "internet";
  name: string;
  code: string;
  zone?: string;
  parentCabinetId?: string;
  status: "operational" | "maintenance" | "offline";
  /** Bounded tenant-authorized summaries; null means unavailable/over bound. */
  amperage?: number | null;
  switchCount?: number | null;
  internetCount?: number | null;
  customerCount?: number | null;
  /** count of suspended (not-functioning) switches attached to this cabinet */
  alertSwitches?: number;
};

/** Minimal structural type compatible with react-d3-tree's RawNodeDatum. */
export type TreeNode = {
  name: string;
  attributes: Record<string, string | number | boolean>;
  children: TreeNode[];
};

/** Children shown per node before collapsing into a "+N more" pill. */
export const TRUNCATE_N = 8;

export type BuildOpts = {
  kindFilter: string;
  /**
   * Multi-select form of `kindFilter`; wins when non-empty. Lets the graph
   * filter to several cabinet kinds at once (e.g. electricity + TV).
   */
  kinds?: string[];
  /** parent cabinet ids whose full child list is expanded (vs truncated) */
  expandedGroups: Set<string>;
  /** parent cabinet ids manually collapsed — children hidden entirely */
  collapsed: Set<string>;
};

/**
 * Ancestor chain of a cabinet, nearest-parent first and including the cabinet
 * itself. Drives the active-path highlight and the hover dimming: everything
 * outside this set fades to 30%. Root cabinets (and the grid anchor) end the
 * walk; a parent cycle cannot loop forever thanks to the depth guard.
 */
export function ancestorPathIds(
  cabinets: TreeCabinet[],
  id: string,
): string[] {
  const byId = new Map(cabinets.map((c) => [c._id, c]));
  const path = [id];
  let cursor = byId.get(id)?.parentCabinetId;
  let guard = 0;
  while (cursor && guard < 100) {
    path.push(cursor);
    if (path.length > cabinets.length + 1) break;
    cursor = byId.get(cursor)?.parentCabinetId;
    guard++;
  }
  return path;
}

/**
 * Scope the flat cabinet list to one cabinet's neighborhood: its upstream
 * chain to the grid (with sibling cabinets off that chain) plus its ENTIRE
 * downstream subtree. Used by the cabinet detail screen so opening a
 * cabinet shows THAT cabinet directly, not the whole network.
 */
export function scopeToFocus(
  cabinets: TreeCabinet[],
  focusId: string,
): TreeCabinet[] {
  const byId = new Map(cabinets.map((c) => [c._id, c]));
  const focus = byId.get(focusId);
  // A partial cursor page may not contain the requested cabinet yet. Returning
  // the unrelated page here makes the detail screen look like the wrong tree.
  if (!focus) return [];

  const keep = new Set<string>([focusId]);

  // Upstream: walk parent links to the grid, keeping each ancestor AND the
  // sibling cabinets hanging off that chain (so the focus branches off a
  // recognizable chain rather than a bare line).
  let cursor = focus.parentCabinetId
    ? byId.get(focus.parentCabinetId)
    : undefined;
  let guard = 0;
  while (cursor && guard < 50) {
    keep.add(cursor._id);
    for (const sib of cabinets) {
      if (sib.parentCabinetId === cursor._id) keep.add(sib._id);
    }
    cursor = cursor.parentCabinetId
      ? byId.get(cursor.parentCabinetId)
      : undefined;
    guard++;
  }

  // Downstream: full subtree via BFS.
  const queue = [focusId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const c of cabinets) {
      if (c.parentCabinetId === cur && !keep.has(c._id)) {
        keep.add(c._id);
        queue.push(c._id);
      }
    }
  }

  return cabinets.filter((c) => keep.has(c._id));
}

export function buildForest(
  cabinets: TreeCabinet[],
  opts: BuildOpts,
): TreeNode[] {
  const kinds =
    opts.kinds && opts.kinds.length > 0
      ? new Set(opts.kinds)
      : opts.kindFilter === "all"
        ? null
        : new Set([opts.kindFilter]);
  const visible = kinds ? cabinets.filter((c) => kinds.has(c.kind)) : cabinets;
  const byParent = new Map<string, TreeCabinet[]>();
  const roots: TreeCabinet[] = [];
  const ids = new Set(visible.map((c) => c._id));
  for (const c of visible) {
    if (c.parentCabinetId && ids.has(c.parentCabinetId)) {
      const list = byParent.get(c.parentCabinetId) ?? [];
      list.push(c);
      byParent.set(c.parentCabinetId, list);
    } else {
      roots.push(c); // no parent, or parent filtered out
    }
  }

  const toNode = (c: TreeCabinet): TreeNode => {
    const kids = (byParent.get(c._id) ?? []).sort((a, b) =>
      a.code.localeCompare(b.code),
    );
    const isCollapsed = opts.collapsed.has(c._id);
    const expanded = opts.expandedGroups.has(c._id);
    const shown = isCollapsed
      ? []
      : expanded
        ? kids
        : kids.slice(0, TRUNCATE_N);
    const hidden = kids.length - shown.length;
    const childNodes = shown.map(toNode);
    if (hidden > 0 && !isCollapsed) {
      // Synthetic "show more" node — clicking it expands this group. A fully
      // collapsed node shows no pill: the chevron badge already carries the
      // hidden-children count.
      childNodes.push({
        name: `+${hidden} more`,
        attributes: {
          _id: "",
          label: "",
          kind: "more",
          status: "operational",
          zone: "",
          moreOf: c._id,
          alertSwitches: 0,
        },
        children: [],
      });
    }

    // Severity rollup over the ENTIRE subtree (not just direct children):
    // "alert" = something not functioning below/here (offline cabinet or ≥1
    // suspended switch); "warn" = maintenance only.
    const ownAlert =
      c.status === "offline" || (c.alertSwitches ?? 0) > 0;
    const ownWarn = c.status === "maintenance";
    const subtreeAlert =
      ownAlert || childNodes.some((n) => n.attributes.subtreeAlert === true);
    const subtreeWarn =
      (!subtreeAlert && ownWarn) ||
      (!subtreeAlert &&
        childNodes.some((n) => n.attributes.subtreeWarn === true));

    return {
      name: c.code,
      attributes: {
        _id: c._id,
        label: c.name,
        kind: c.kind,
        status: c.status,
        zone: c.zone ?? "",
        amperage: c.amperage == null ? "—" : Math.round(c.amperage).toLocaleString(),
        internetCount: c.internetCount == null ? "—" : c.internetCount.toLocaleString(),
        switchCount: c.switchCount == null ? "—" : Math.round(c.switchCount).toLocaleString(),
        customerCount: c.customerCount == null ? "—" : Math.round(c.customerCount).toLocaleString(),
        childCount: kids.length,
        collapsed: isCollapsed,
        alertSwitches: c.alertSwitches ?? 0,
        subtreeAlert,
        subtreeWarn,
      },
      children: childNodes,
    };
  };

  const rootNodes = roots
    .sort((a, b) => a.code.localeCompare(b.code))
    .map(toNode);
  // react-d3-tree lays out `data[0]` only, so a multi-root forest would drop
  // every root after the first (children of other cabinets invisible).
  // Multi-root → anchor under a virtual "Grid feed" node; a single root is
  // rendered directly (the extra node would be pure noise).
  if (rootNodes.length === 1) return rootNodes;
  return [
    {
      name: "GRID",
      attributes: {
        _id: "",
        label: "Grid feed",
        kind: "grid",
        status: "operational",
        zone: "",
        childCount: rootNodes.length,
        collapsed: false,
        alertSwitches: 0,
        subtreeAlert: rootNodes.some((n) => n.attributes.subtreeAlert === true),
        subtreeWarn: rootNodes.some((n) => n.attributes.subtreeWarn === true),
      },
      children: rootNodes,
    },
  ];
}
