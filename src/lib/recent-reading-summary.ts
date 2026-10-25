export const MAX_RECENT_READING_ROWS = 8_000;

export interface RecentReadingInput {
  tenantId: string;
  clientId: string;
  year: number;
  month: number;
  kwh: number;
}

export type RecentReadingSummary =
  | { status: "unavailable"; periods: [] }
  | {
      status: "available";
      periods: { key: string; label: string; kwh: number }[];
    };

/** Summarize newest-first rows only when the latest six periods are complete. */
export function summarizeRecentReadings(
  candidates: readonly RecentReadingInput[],
  tenantId: string,
  clientId: string,
): RecentReadingSummary {
  const totals = new Map<string, { year: number; month: number; kwh: number }>();
  let complete = candidates.length <= MAX_RECENT_READING_ROWS;

  for (const reading of candidates) {
    if (reading.tenantId !== tenantId || reading.clientId !== clientId ||
      !Number.isInteger(reading.year) || reading.year < 1900 || reading.year > 9999 ||
      !Number.isInteger(reading.month) || reading.month < 1 || reading.month > 12 ||
      !Number.isSafeInteger(reading.kwh) || reading.kwh < 0) {
      return { status: "unavailable", periods: [] };
    }
    const key = `${reading.year}-${String(reading.month).padStart(2, "0")}`;
    if (!totals.has(key) && totals.size === 6) {
      complete = true;
      break;
    }
    const previous = totals.get(key);
    const kwh = (previous?.kwh ?? 0) + reading.kwh;
    if (!Number.isSafeInteger(kwh)) return { status: "unavailable", periods: [] };
    totals.set(key, { year: reading.year, month: reading.month, kwh });
  }

  if (!complete) return { status: "unavailable", periods: [] };
  const periods = [...totals.values()]
    .sort((a, b) => a.year - b.year || a.month - b.month)
    .map(({ year, month, kwh }) => ({
      key: `${year}-${String(month).padStart(2, "0")}`,
      label: `${month}/${String(year).slice(2)}`,
      kwh,
    }));
  return { status: "available", periods };
}
