import { describe, expect, it } from "vitest";
import {
  computeJobStats,
  fmtDuration,
  jobHealth,
  pruneOldLogs,
  runLogCleanupBatches,
  shouldLogIdle,
  MAX_AGE_DAYS,
  RETAIN_PER_JOB,
  STALE_AFTER_MS,
} from "../job-status";

describe("shouldLogIdle", () => {
  it("logs at most once per 5-minute window (heartbeat throttling)", () => {
    // Start of a 5-min window → inside the first minute → log.
    expect(shouldLogIdle(0)).toBe(true);
    expect(shouldLogIdle(30_000)).toBe(true);
    // Later in the window → already logged → stay quiet.
    expect(shouldLogIdle(61_000)).toBe(false);
    expect(shouldLogIdle(4 * 60_000)).toBe(false);
    // Next window starts → log again.
    expect(shouldLogIdle(5 * 60_000)).toBe(true);
  });
});

describe("runLogCleanupBatches", () => {
  it("keeps requesting chunks until the cleanup is complete", async () => {
    const responses = [
      { removed: 4_000, hasMore: true },
      { removed: 12, hasMore: false },
    ];
    const result = await runLogCleanupBatches(async () => responses.shift()!);

    expect(result).toEqual({ removed: 4_012, hasMore: false });
  });

  it("stops after a bounded number of chunks and reports unfinished cleanup", async () => {
    const result = await runLogCleanupBatches(async () => ({ removed: 4_000, hasMore: true }));

    expect(result).toEqual({ removed: 80_000, hasMore: true });
  });
});

describe("computeJobStats", () => {
  it("counts levels and finds the most recent run", () => {
    const s = computeJobStats([
      { level: "success", createdAt: 100 },
      { level: "error", createdAt: 200 },
      { level: "warn", createdAt: 300 },
      { level: "success", createdAt: 400 },
      { level: "info", createdAt: 350 },
    ]);
    expect(s).toEqual({
      total: 5,
      success: 2,
      failed: 1,
      warned: 1,
      lastRunAt: 400,
      lastLevel: "success",
    });
  });

  it("handles an empty log", () => {
    expect(computeJobStats([])).toEqual({
      total: 0,
      success: 0,
      failed: 0,
      warned: 0,
      lastRunAt: undefined,
      lastLevel: undefined,
    });
  });
});

describe("jobHealth", () => {
  const now = 1_000_000;

  it("is stale with no logs at all", () => {
    expect(jobHealth(computeJobStats([]), now)).toBe("stale");
  });

  it("is healthy after a recent success", () => {
    const s = computeJobStats([{ level: "success", createdAt: now - 60_000 }]);
    expect(jobHealth(s, now)).toBe("healthy");
  });

  it("is stale when the last run is older than the stale window", () => {
    const s = computeJobStats([
      { level: "success", createdAt: now - STALE_AFTER_MS - 1 },
    ]);
    expect(jobHealth(s, now)).toBe("stale");
  });

  it("is failing when the latest run errored and errors dominate", () => {
    const s = computeJobStats([
      { level: "success", createdAt: now - 300_000 },
      { level: "error", createdAt: now - 200_000 },
      { level: "error", createdAt: now - 100_000 },
    ]);
    expect(jobHealth(s, now)).toBe("failing");
  });

  it("stays healthy when errors exist but the latest run succeeded", () => {
    const s = computeJobStats([
      { level: "error", createdAt: now - 200_000 },
      { level: "success", createdAt: now - 60_000 },
    ]);
    expect(jobHealth(s, now)).toBe("healthy");
  });

  it("stays healthy when the latest run failed but successes dominate", () => {
    const s = computeJobStats([
      { level: "success", createdAt: now - 300_000 },
      { level: "success", createdAt: now - 200_000 },
      { level: "error", createdAt: now - 60_000 },
    ]);
    expect(jobHealth(s, now)).toBe("healthy");
  });
});

describe("pruneOldLogs", () => {
  const now = 10 * 86_400_000; // day 10

  it("keeps everything under both limits", () => {
    const rows = [
      { id: "a", job: "j1", createdAt: now - 1000 },
      { id: "b", job: "j1", createdAt: now - 2000 },
    ];
    expect(pruneOldLogs(rows, now)).toEqual([]);
  });

  it("drops rows older than MAX_AGE_DAYS even if under the count cap", () => {
    const old = now - (MAX_AGE_DAYS + 1) * 86_400_000;
    const rows = [
      { id: "old", job: "j1", createdAt: old },
      { id: "new", job: "j1", createdAt: now - 1000 },
    ];
    expect(pruneOldLogs(rows, now)).toEqual(["old"]);
  });

  it("caps per-job count, keeping the newest rows", () => {
    // 503 rows, r0 newest → keep newest 500, prune the 3 oldest.
    const rows = Array.from({ length: RETAIN_PER_JOB + 3 }, (_, i) => ({
      id: `r${i}`,
      job: "j1",
      createdAt: now - (i + 1) * 1000, // r0 newest
    }));
    const plan = pruneOldLogs(rows, now);
    expect(plan).toHaveLength(3);
    expect(plan).toEqual(["r500", "r501", "r502"]); // oldest three
  });

  it("applies the cap independently per job", () => {
    const rows = [
      ...Array.from({ length: RETAIN_PER_JOB + 1 }, (_, i) => ({
        id: `a${i}`,
        job: "j1",
        createdAt: now - (i + 1) * 1000,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `b${i}`,
        job: "j2",
        createdAt: now - (i + 1) * 1000,
      })),
    ];
    const plan = pruneOldLogs(rows, now);
    expect(plan).toEqual(["a500"]); // only j1's oldest extra row (a0..a500)
  });

  it("handles an empty log", () => {
    expect(pruneOldLogs([], now)).toEqual([]);
  });
});

describe("fmtDuration", () => {
  it("formats ms, seconds, and minutes", () => {
    expect(fmtDuration(850)).toBe("850ms");
    expect(fmtDuration(1200)).toBe("1.2s");
    expect(fmtDuration(125_000)).toBe("2m 5s");
    expect(fmtDuration(180_000)).toBe("3m");
    expect(fmtDuration(-1)).toBe("—");
    expect(fmtDuration(NaN)).toBe("—");
  });
});
