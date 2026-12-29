/**
 * Dynamic switch types (per-tenant catalog, set in Settings → Electricity).
 * (TDD: covered by switch-types.test.ts)
 *
 * A switch type is { capacity, kind, fixedCost? }:
 * - capacity: amperes (5, 10, 15, 20, 30…)
 * - kind: "mono" (single-phase) | "triphase" (three-phase)
 * - fixedCost: the type's monthly fixed charge in integer cents. Fixed-mode
 *   switches use it as their electricity charge; consumption switches add it
 *   to the measured usage charge. Absent/0 = free.
 *
 * The canonical string stored on switches.type is derived from the two
 * attributes so display everywhere is a single source of truth:
 * - mono:      "10A"
 * - triphase:  "30A-3Φ"  (three-phase 30A)
 */

export type SwitchKind = "mono" | "triphase";

export interface SwitchTypeDef {
  capacity: number;
  kind: SwitchKind;
  /** monthly fixed charge in integer cents (0/absent = no fee) */
  fixedCost?: number;
}

/** Canonical stored/display string for a switch type. */
export function switchTypeLabel(def: Pick<SwitchTypeDef, "capacity" | "kind">): string {
  return def.kind === "triphase" ? `${def.capacity}A-3Φ` : `${def.capacity}A`;
}

/** Parse a canonical label back into its parts; null when malformed. */
export function parseSwitchTypeLabel(label: string): SwitchTypeDef | null {
  const m = /^(\d+)A(?:-3Φ)?$/.exec(label.trim());
  if (!m) return null;
  return { capacity: Number(m[1]), kind: label.includes("-3Φ") ? "triphase" : "mono" };
}

const KINDS: readonly string[] = ["mono", "triphase"];

/**
 * Normalize a raw catalog row (from the Settings form) into a validated
 * SwitchTypeDef. Returns an error message instead of throwing so the UI can
 * surface it inline. Capacity must be a positive integer ≤ 1000; cost must
 * be a non-negative integer of cents; duplicates (same capacity+kind) are
 * rejected.
 */
export function normalizeSwitchTypeDef(
  raw: { capacity: string | number; kind: string; fixedCost?: string | number },
  all: readonly SwitchTypeDef[],
): { def: SwitchTypeDef } | { error: string } {
  const cap = typeof raw.capacity === "number" ? raw.capacity : Number(String(raw.capacity).trim());
  if (!Number.isInteger(cap) || cap <= 0 || cap > 1000) {
    return { error: "Capacity must be a whole number between 1 and 1000" };
  }
  if (!KINDS.includes(raw.kind)) return { error: "Wiring type must be mono or triphase" };
  const kind = raw.kind as SwitchKind;
  let fixedCost: number | undefined;
  if (raw.fixedCost !== undefined && raw.fixedCost !== null && String(raw.fixedCost).trim() !== "") {
    const c = typeof raw.fixedCost === "number" ? raw.fixedCost : Number(String(raw.fixedCost).trim());
    if (!Number.isSafeInteger(c) || c < 0) {
      return { error: "Fixed cost must be a non-negative integer of cents" };
    }
    fixedCost = c;
  }
  const def: SwitchTypeDef = { capacity: cap, kind, ...(fixedCost !== undefined ? { fixedCost } : {}) };
  if (all.some((d) => d.capacity === cap && d.kind === kind)) {
    return { error: "This capacity and wiring type combination already exists" };
  }
  return { def };
}

/** Normalize an entire catalog, skipping invalid rows and dropping dupes. */
export function normalizeSwitchTypes(
  raw: ReadonlyArray<{ capacity: string | number; kind: string; fixedCost?: string | number }>,
): SwitchTypeDef[] {
  const out: SwitchTypeDef[] = [];
  for (const r of raw) {
    const res = normalizeSwitchTypeDef(r, out);
    if ("def" in res) out.push(res.def);
  }
  return out;
}

/** Labels for a catalog (canonical order: mono by capacity, triphase last). */
export function switchTypeLabels(catalog: readonly SwitchTypeDef[]): string[] {
  const sorted = [...catalog].sort(
    (a, b) => (a.kind === b.kind ? a.capacity - b.capacity : a.kind === "mono" ? -1 : 1),
  );
  return sorted.map(switchTypeLabel);
}

/**
 * Resolve the monthly fixed charge for a stored switch type label.
 * Matches by capacity+kind, so a catalog entry always wins regardless of the
 * label string. Returns the type's fixedCost (0 when the entry has none) or
 * null when no catalog entry matches — the switch's type is no longer in the
 * tenant's catalog and the admin must re-add it or re-map the switch.
 */
export function resolveSwitchFixedCost(
  type: string,
  catalog: readonly SwitchTypeDef[],
): number | null {
  const parsed = parseSwitchTypeLabel(type);
  if (!parsed) return null;
  const def = catalog.find((d) => d.capacity === parsed.capacity && d.kind === parsed.kind);
  return def ? (def.fixedCost ?? 0) : null;
}

/**
 * The starter catalog written by settings.ensure and the seed/demo seeders.
 * A shared constant (not a billing fallback): billing only ever reads the
 * tenant's own settings.switchTypes catalog.
 */
export function seedSwitchTypeCatalog(): SwitchTypeDef[] {
  return [
    { capacity: 5, kind: "mono", fixedCost: 200 },
    { capacity: 10, kind: "mono", fixedCost: 300 },
    { capacity: 15, kind: "mono", fixedCost: 400 },
    { capacity: 20, kind: "mono", fixedCost: 600 },
    { capacity: 30, kind: "triphase", fixedCost: 1500 },
  ];
}
