export type NetworkPricingMode = "official" | "fixed" | "percent";
export type NetworkAssetStatus = "active" | "suspended" | "archived";

export function assertValidPrice(value: number | undefined): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Price must be a non-negative integer amount in cents");
  }
}

export function assertValidPricing(
  mode: NetworkPricingMode,
  price: number | undefined,
  percentOf: number | undefined,
): void {
  assertValidPrice(price);
  if (mode === "fixed" && price === undefined) {
    throw new Error("Fixed price override requires a non-negative integer amount in cents");
  }
  if (mode === "percent" &&
    (percentOf === undefined || !Number.isInteger(percentOf) || percentOf < 1 || percentOf > 1000)) {
    throw new Error("Percent must be a whole number between 1 and 1000");
  }
}

export function assertStatusTransition(
  current: NetworkAssetStatus,
  next: NetworkAssetStatus,
): void {
  if (current === "archived" && next !== "archived") {
    throw new Error("Archived assets cannot be reactivated");
  }
}
