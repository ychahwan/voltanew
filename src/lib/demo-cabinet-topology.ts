/** Parent selection for the synthetic Dora demo electricity feed tree. */
export function demoElectricityParentId(
  zoneIndex: number,
  indexWithinZone: number,
  zoneRootCodes: readonly string[],
  previousCode: string | undefined,
  rng: () => number,
): string | undefined {
  if (indexWithinZone === 0) {
    if (zoneIndex === 0) return undefined;
    const mainRoot = zoneRootCodes[0];
    if (!mainRoot) throw new RangeError("Main electricity root must be seeded first");
    return mainRoot;
  }

  const zoneRoot = zoneRootCodes[zoneIndex];
  if (!zoneRoot) throw new RangeError(`Missing electricity root for zone ${zoneIndex}`);
  if (indexWithinZone <= 5) return zoneRoot;
  return previousCode && rng() < 0.7 ? previousCode : zoneRoot;
}

/** Keep TV cabinets connected to one another, never to an electricity cabinet. */
export function demoTvParentId(
  index: number,
  createdTvCodes: readonly string[],
): string | undefined {
  if (index === 0) return undefined;
  const root = createdTvCodes[0];
  if (!root) throw new RangeError("TV root must be seeded first");
  return root;
}
