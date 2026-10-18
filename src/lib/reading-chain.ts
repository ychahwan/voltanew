export interface ReadingChainEntry {
  id: string;
  year: number;
  month: number;
  currValue: number;
}

export interface ChainedReading extends ReadingChainEntry {
  prevValue: number;
  kwh: number;
}

/** Sort meter reads chronologically and derive every stored delta. */
export function calculateReadingChain(
  entries: ReadingChainEntry[],
): ChainedReading[] {
  const sorted = [...entries].sort((a, b) => a.year - b.year || a.month - b.month);
  const periods = new Set<string>();
  let previous = 0;
  return sorted.map((entry) => {
    if (
      !Number.isInteger(entry.year) || entry.year < 1900 || entry.year > 9999 ||
      !Number.isInteger(entry.month) || entry.month < 1 || entry.month > 12 ||
      !Number.isSafeInteger(entry.currValue) || entry.currValue < 0
    ) {
      throw new Error("Reading period or meter value is invalid");
    }
    const key = `${entry.year}-${entry.month}`;
    if (periods.has(key)) throw new Error(`Duplicate reading for ${entry.month}/${entry.year}`);
    periods.add(key);
    if (entry.currValue < previous) {
      throw new Error(
        `Reading ${entry.month}/${entry.year} (${entry.currValue}) is below the prior meter value (${previous})`,
      );
    }
    const chained = {
      ...entry,
      prevValue: previous,
      kwh: entry.currValue - previous,
    };
    previous = entry.currValue;
    return chained;
  });
}
