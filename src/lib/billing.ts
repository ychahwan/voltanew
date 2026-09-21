/**
 * Integer-cent money helpers. All bill math goes through here so no
 * floating-point drift can enter amounts. (TDD: covered by billing.test.ts)
 */
export type Money = number; // integer cents

export function moneyToCents(input: string | number): Money {
  const s = String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error(`Invalid money value: ${input}`);
  }
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function centsToMoney(cents: number): Money {
  if (!Number.isInteger(cents)) throw new Error(`Not integer cents: ${cents}`);
  return cents;
}

export function addMoney(a: Money, b: Money): Money {
  return a + b;
}

export function mulMoney(m: Money, quantity: number): Money {
  // round half up to the cent
  return Math.round(m * quantity);
}

export function roundMoney(m: Money): Money {
  return Math.round(m);
}

export function formatMoney(m: Money, currency: "USD" | "LBP" = "USD"): string {
  const value = m / 100;
  const formatted = value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  });
  return `${formatted} ${currency}`;
}
