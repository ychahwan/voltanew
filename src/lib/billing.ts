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

/** Convert integer cents using a tenant rate quoted as LBP per USD. */
export function convertMoney(
  amount: Money,
  from: "USD" | "LBP",
  to: "USD" | "LBP",
  usdToLbpRate: number,
): Money {
  requireSafeInteger(amount, "Money amount in cents");
  if (amount < 0) throw new Error("Money amount in cents must be non-negative");
  if (from === to) return amount;
  if (!Number.isFinite(usdToLbpRate) || usdToLbpRate <= 0) {
    throw new Error("USD → LBP exchange rate must be positive");
  }

  const match = String(usdToLbpRate).match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if (!match) throw new Error("USD → LBP exchange rate must be a valid decimal number");
  const fraction = match[2] ?? "";
  const exponent = Number(match[3] ?? 0);
  const scale = fraction.length - exponent;
  const digits = BigInt(`${match[1]}${fraction}`);
  const rateNumerator = scale >= 0 ? digits : digits * 10n ** BigInt(-scale);
  const rateDenominator = scale >= 0 ? 10n ** BigInt(scale) : 1n;
  const numerator = BigInt(amount) * (from === "USD" ? rateNumerator : rateDenominator);
  const denominator = from === "USD" ? rateDenominator : rateNumerator;
  const rounded = (numerator + denominator / 2n) / denominator;
  return requireSafeInteger(Number(rounded), "Converted money in cents");
}

/** Sum independent currency balances after converting each into one display currency. */
export function sumAmountsInCurrency(
  rows: readonly { amount: number; currency: string }[],
  currency: "USD" | "LBP",
  usdToLbpRate: number,
): Money {
  let total = 0;
  for (const row of rows) {
    if (row.currency !== "USD" && row.currency !== "LBP") {
      throw new Error("Unsupported balance currency");
    }
    total = addMoney(
      total,
      convertMoney(row.amount, row.currency, currency, usdToLbpRate),
    );
  }
  return total;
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

/** Apply a decimal percentage to integer cents using exact decimal arithmetic.
 * Percentage settings are represented as JS numbers, but their string form is
 * the user-entered decimal value (including scientific notation for extremes).
 */
export function applyPercentMoney(amount: Money, percent: number): Money {
  requireSafeInteger(amount, "Money amount in cents");
  if (amount < 0) throw new Error("Money amount in cents must be non-negative");
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new Error("Percentage must be between 0 and 100");
  }

  const match = String(percent).match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if (!match) throw new Error("Percentage must be a valid decimal number");
  const fraction = match[2] ?? "";
  const exponent = Number(match[3] ?? 0);
  const scale = fraction.length - exponent;
  const digits = BigInt(`${match[1]}${fraction}`);
  const rateNumerator = scale >= 0 ? digits : digits * 10n ** BigInt(-scale);
  const rateDenominator = scale >= 0 ? 10n ** BigInt(scale) : 1n;
  const numerator = BigInt(amount) * rateNumerator;
  const denominator = rateDenominator * 100n;
  const rounded = (numerator + denominator / 2n) / denominator;
  return requireSafeInteger(Number(rounded), "Percentage amount in cents");
}

export function formatMoney(m: Money, currency: "USD" | "LBP" = "USD"): string {
  const value = m / 100;
  const formatted = value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  });
  return `${formatted} ${currency}`;
}
