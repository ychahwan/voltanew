import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_READING_ROWS,
  summarizeRecentReadings,
  type RecentReadingInput,
} from "./recent-reading-summary";

const reading = (year: number, month: number, kwh: number): RecentReadingInput => ({
  tenantId: "tenant-a",
  clientId: "client-a",
  year,
  month,
  kwh,
});

describe("summarizeRecentReadings", () => {
  it("aggregates the six newest complete periods in chronological output order", () => {
    const rows = [
      reading(2026, 12, 2), reading(2026, 12, 3),
      reading(2026, 11, 4), reading(2026, 10, 5),
      reading(2026, 9, 6), reading(2026, 8, 7),
      reading(2026, 7, 8), reading(2026, 6, 100),
    ];

    expect(summarizeRecentReadings(rows, "tenant-a", "client-a")).toEqual({
      status: "available",
      periods: [
        { key: "2026-07", label: "7/26", kwh: 8 },
        { key: "2026-08", label: "8/26", kwh: 7 },
        { key: "2026-09", label: "9/26", kwh: 6 },
        { key: "2026-10", label: "10/26", kwh: 5 },
        { key: "2026-11", label: "11/26", kwh: 4 },
        { key: "2026-12", label: "12/26", kwh: 5 },
      ],
    });
  });

  it("fails closed when the row cap ends inside a period before its boundary is proven", () => {
    const rows = Array.from({ length: MAX_RECENT_READING_ROWS + 1 }, () => reading(2026, 12, 1));
    expect(summarizeRecentReadings(rows, "tenant-a", "client-a")).toEqual({
      status: "unavailable",
      periods: [],
    });
  });

  it("returns exact latest periods when the sixth-period boundary is proven", () => {
    const rows = [
      ...Array.from({ length: MAX_RECENT_READING_ROWS - 5 }, () => reading(2026, 12, 1)),
      reading(2026, 11, 2),
      reading(2026, 10, 3),
      reading(2026, 9, 4),
      reading(2026, 8, 5),
      reading(2026, 7, 6),
      reading(2026, 6, 7),
    ];
    expect(summarizeRecentReadings(rows, "tenant-a", "client-a")).toEqual({
      status: "available",
      periods: [
        { key: "2026-07", label: "7/26", kwh: 6 },
        { key: "2026-08", label: "8/26", kwh: 5 },
        { key: "2026-09", label: "9/26", kwh: 4 },
        { key: "2026-10", label: "10/26", kwh: 3 },
        { key: "2026-11", label: "11/26", kwh: 2 },
        { key: "2026-12", label: "12/26", kwh: MAX_RECENT_READING_ROWS - 5 },
      ],
    });
  });

  it("rejects cross-tenant, malformed, and unsafe totals", () => {
    expect(summarizeRecentReadings([{ ...reading(2026, 12, 1), tenantId: "tenant-b" }], "tenant-a", "client-a").status)
      .toBe("unavailable");
    expect(summarizeRecentReadings([reading(2026, 13, 1)], "tenant-a", "client-a").status)
      .toBe("unavailable");
    expect(summarizeRecentReadings([reading(2026, 12, Number.MAX_SAFE_INTEGER), reading(2026, 12, 1)], "tenant-a", "client-a").status)
      .toBe("unavailable");
  });
});
