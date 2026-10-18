/**
 * Integer-cent money helpers. All bill math goes through here so no
 * floating-point drift can enter amounts. (TDD: covered by billing.test.ts)
 */
export type Money = number; // integer cents

function requireSafeInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer`);
  }
  return value;
}

export function moneyToCents(input: string | number): Money {
  const s = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error(`Invalid money value: ${input}`);
  }
  const [whole, frac = ""] = s.split(".");
  return requireSafeInteger(Number(whole) * 100 + Number(frac.padEnd(2, "0")), "Money amount in cents");
}

export function centsToMoney(cents: number): Money {
  return requireSafeInteger(cents, `Not safe integer cents: ${cents}`);
}

export function addMoney(a: Money, b: Money): Money {
  requireSafeInteger(a, "Money value");
  requireSafeInteger(b, "Money value");
  return requireSafeInteger(a + b, "Money sum in cents");
}

export function mulMoney(m: Money, quantity: number): Money {
  // round half up to the cent
  requireSafeInteger(m, "Money value");
  if (!Number.isFinite(quantity)) throw new Error("Money quantity must be finite");
  return requireSafeInteger(Math.round(m * quantity), "Money product in cents");
}

export function roundMoney(m: Money): Money {
  if (!Number.isFinite(m)) throw new Error("Money value must be finite");
  return requireSafeInteger(Math.round(m), "Rounded money in cents");
}

export function formatMoney(m: Money, currency: "USD" | "LBP" = "USD"): string {
  const value = m / 100;
  const formatted = value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  });
  return `${formatted} ${currency}`;
}
