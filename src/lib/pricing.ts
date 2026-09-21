/**
 * Per-service price override resolution.
 * (TDD: covered by pricing.test.ts → resolveServicePrice)
 *
 * A TV cable or switch can either use the official (settings) price, an
 * explicit fixed override in cents, or a percentage of the official price.
 */

export type PriceOverride =
  | { mode: "fixed"; value: number } // integer cents
  | { mode: "percent"; value: number }; // 1..1000 (% of official price)

/**
 * Resolve the effective unit price in integer cents.
 * - `null` official price + percent override → null (caller falls back)
 * - invalid overrides (negative, fractional, 0%) → official price
 */
export function resolveServicePrice(
  override: PriceOverride | undefined,
  official: number | null | undefined,
): number | null {
  if (!override) return official ?? null;
  const { mode, value } = override;

  if (mode === "fixed") {
    if (!Number.isInteger(value) || value < 0) return official ?? null;
    return value;
  }

  // percent
  if (!Number.isInteger(value) || value <= 0) return official ?? null;
  if (official === null || official === undefined) return null;
  return Math.round((official * value) / 100);
}
