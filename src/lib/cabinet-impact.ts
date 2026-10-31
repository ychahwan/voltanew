export type CabinetImpactInput = {
  id: string;
  parentId?: string | null;
  amperage?: number | null;
  switchCount?: number | null;
  customerCount?: number | null;
};

export type CabinetImpactSummary = {
  affectedCabinetCount: number;
  downstreamCabinetCount: number;
  amperage: number | null;
  switchCount: number | null;
  customerCount: number | null;
};

export type CabinetOutageAssessment = CabinetImpactSummary & {
  affectedCabinetIds: string[];
  trippedCabinetCount: number;
};

function descendantsFor(
  childrenByParent: Map<string, string[]>,
  selectedId: string,
): Set<string> {
  const affectedIds = new Set([selectedId]);
  const queue = [selectedId];
  for (let index = 0; index < queue.length; index += 1) {
    for (const childId of childrenByParent.get(queue[index]) ?? []) {
      if (affectedIds.has(childId)) continue;
      affectedIds.add(childId);
      queue.push(childId);
    }
  }
  return affectedIds;
}

function summarizeImpact(
  cabinetsById: Map<string, CabinetImpactInput>,
  affectedIds: Set<string>,
): Omit<CabinetImpactSummary, "downstreamCabinetCount"> {
  const affected = [...affectedIds].flatMap((id) => {
    const cabinet = cabinetsById.get(id);
    return cabinet ? [cabinet] : [];
  });
  const sumKnown = (read: (cabinet: CabinetImpactInput) => number | null | undefined) => {
    const values = affected
      .map(read)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
  };

  return {
    affectedCabinetCount: affected.length,
    amperage: sumKnown((cabinet) => cabinet.amperage),
    switchCount: sumKnown((cabinet) => cabinet.switchCount),
    customerCount: sumKnown((cabinet) => cabinet.customerCount),
  };
}

function buildChildrenIndex(cabinets: CabinetImpactInput[]) {
  const childrenByParent = new Map<string, string[]>();
  for (const cabinet of cabinets) {
    if (!cabinet.parentId) continue;
    const children = childrenByParent.get(cabinet.parentId) ?? [];
    children.push(cabinet.id);
    childrenByParent.set(cabinet.parentId, children);
  }
  return childrenByParent;
}

/** Combine multiple hypothetical trips, counting shared downstream cabinets once. */
export function assessCabinetOutage(
  cabinets: CabinetImpactInput[],
  trippedIds: Iterable<string>,
): CabinetOutageAssessment | null {
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));
  const validTrippedIds = new Set([...trippedIds].filter((id) => byId.has(id)));
  if (validTrippedIds.size === 0) return null;

  const childrenByParent = buildChildrenIndex(cabinets);
  const affectedIds = new Set<string>();
  for (const id of validTrippedIds) {
    for (const affectedId of descendantsFor(childrenByParent, id)) {
      affectedIds.add(affectedId);
    }
  }
  const summary = summarizeImpact(byId, affectedIds);
  return {
    ...summary,
    downstreamCabinetCount: Math.max(0, summary.affectedCabinetCount - validTrippedIds.size),
    affectedCabinetIds: [...affectedIds],
    trippedCabinetCount: validTrippedIds.size,
  };
}

/** Estimate the selected cabinet's recorded downstream exposure, counting
 * each cabinet once even if malformed relationship data contains a cycle. */
export function assessCabinetImpact(
  cabinets: CabinetImpactInput[],
  selectedId: string,
): CabinetImpactSummary | null {
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));
  const selected = byId.get(selectedId);
  if (!selected) return null;

  const affectedIds = descendantsFor(buildChildrenIndex(cabinets), selectedId);
  return {
    ...summarizeImpact(byId, affectedIds),
    downstreamCabinetCount: affectedIds.size - 1,
  };
}
