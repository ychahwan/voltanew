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
    if (!Number.isSafeInteger(value) || value < 0) return official ?? null;
    return value;
  }

  // percent
  if (!Number.isSafeInteger(value) || value <= 0) return official ?? null;
  if (official === null || official === undefined) return null;
  if (!Number.isSafeInteger(official) || official < 0) {
    throw new Error("Official price must be non-negative safe integer cents");
  }
  // Both operands are integer values by the pricing contract. BigInt keeps
  // their product exact even when the intermediate exceeds Number's exact
  // range; remainder >= 50 preserves Math.round's positive half-up behavior.
  const numerator = BigInt(official) * BigInt(value);
  const rounded = numerator / 100n + (numerator % 100n >= 50n ? 1n : 0n);
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) {
    throw new Error("Resolved price exceeds safe integer cents");
  }
  return result;
}
