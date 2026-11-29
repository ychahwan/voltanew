export type DiagramConnection = { id: string; parent?: string };
export type DiagramPoint = { x: number; y: number };

function childrenByParent(nodes: readonly DiagramConnection[]) {
  const children = new Map<string, string[]>();
  for (const { id, parent } of nodes) {
    if (!parent || parent === id) continue;
    const group = children.get(parent);
    if (group) group.push(id);
    else children.set(parent, [id]);
  }
  return children;
}

export function affectedNodes(nodes: readonly DiagramConnection[], off: ReadonlySet<string>) {
  const children = childrenByParent(nodes);
  const affected = new Set(off);
  const queue = [...off];
  for (const id of queue) for (const child of children.get(id) ?? []) {
    if (affected.has(child)) continue;
    affected.add(child);
    queue.push(child);
  }
  return affected;
}

export function traceConnections(nodes: readonly DiagramConnection[], id: string) {
  const parents = new Map(nodes.map((node) => [node.id, node.parent]));
  const seen = new Set([id]);
  const upstream: string[] = [];
  for (let parent = parents.get(id); parent && parents.has(parent) && !seen.has(parent); parent = parents.get(parent)) {
    seen.add(parent);
    upstream.push(parent);
  }
  const downstream = affectedNodes(nodes, new Set([id]));
  for (const related of seen) downstream.delete(related);
  return { upstream: upstream.reverse(), downstream };
}

export function traceNodeIds(id: string, trace: ReturnType<typeof traceConnections>) {
  return new Set([id, ...trace.upstream, ...trace.downstream]);
}

export function hiddenBranchNodes(nodes: readonly DiagramConnection[], collapsed: ReadonlySet<string>) {
  const children = childrenByParent(nodes);
  const hidden = new Set<string>();
  for (const root of collapsed) {
    const queue = [...children.get(root) ?? []];
    for (const id of queue) {
      if (id === root || hidden.has(id)) continue;
      hidden.add(id);
      queue.push(...children.get(id) ?? []);
    }
  }
  return hidden;
}

export function diagramLayout(nodes: readonly DiagramConnection[]) {
  const ids = new Set(nodes.map((node) => node.id));
  const children = childrenByParent(nodes);
  const levels: string[][] = [];
  const visited = new Set<string>();
  const walk = (roots: string[]) => {
    const queue = roots.map((id) => ({ id, depth: 0 }));
    for (const { id, depth } of queue) {
      if (visited.has(id)) continue;
      visited.add(id);
      (levels[depth] ??= []).push(id);
      for (const child of children.get(id) ?? []) queue.push({ id: child, depth: depth + 1 });
    }
  };
  walk(nodes.filter(({ id, parent }) => !parent || parent === id || !ids.has(parent)).map(({ id }) => id));
  for (const { id } of nodes) if (!visited.has(id)) walk([id]);

  const width = levels.reduce((max, row) => Math.max(max, row.length * 164 + 48), 400);
  const height = Math.max(245, (levels.length - 1) * 184 + 196);
  const positions = new Map<string, DiagramPoint>();
  const levelsById = new Map<string, number>();
  levels.forEach((row, depth) => row.forEach((id, index) => {
    levelsById.set(id, depth + 1);
    positions.set(id, {
      x: width / 2 + (index - (row.length - 1) / 2) * 164,
      y: 100 + depth * 184,
    });
  }));
  return { positions, levelsById, width, height };
}
