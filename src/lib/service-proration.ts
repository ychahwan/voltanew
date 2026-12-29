/** Calendar dates avoid device/server timezone changes in monthly billing. */
export function validateActivationDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Activation date must be YYYY-MM-DD");
  const date = new Date(value + "T00:00:00Z");
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    Number(value.slice(0, 4)) < 1900
  ) {
    throw new Error("Invalid activation date");
  }
  return value;
}

export function prorateMonthlyFee(
  price: number,
  activationDate: string | undefined,
  year: number,
  month: number,
): { amount: number; note: string } {
  if (!Number.isSafeInteger(price) || price < 0)
    throw new Error("Monthly fee must be non-negative integer cents");
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 9999 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  )
    throw new Error("Invalid billing period");
  if (!activationDate) return { amount: price, note: "" };
  validateActivationDate(activationDate);
  const period = `${year}-${String(month).padStart(2, "0")}`;
  const startPeriod = activationDate.slice(0, 7);
  if (startPeriod > period) return { amount: 0, note: " (not yet activated)" };
  if (startPeriod < period) return { amount: price, note: "" };
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const activeDays = days - Number(activationDate.slice(8)) + 1;
  // Integer arithmetic rounds half up once, before VAT.
  const numerator = BigInt(price) * BigInt(activeDays);
  const amount = Number((numerator * 2n + BigInt(days)) / (2n * BigInt(days)));
  return {
    amount,
    note: activeDays === days ? "" : ` (${activeDays}/${days} days)`,
  };
}
