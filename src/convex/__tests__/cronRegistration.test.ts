import { describe, expect, it } from "vitest";
import crons from "../crons";
import { isDue, resolveSchedules, isValidInterval } from "../../lib/job-schedules";

describe("Convex cron registration", () => {
  it("registers a single dispatcher that honours configured schedules", () => {
    expect(crons.isCrons).toBe(true);
    expect(Object.keys(crons.crons)).toEqual(["dispatch scheduled jobs"]);
    expect(crons.crons["dispatch scheduled jobs"]).toEqual({
      name: "jobSchedules:tick",
      args: [{}],
      schedule: { minutes: 1, type: "interval" },
    });
  });
});

describe("job schedule helpers", () => {
  it("defaults to 10/30/60 minutes, enabled", () => {
    const s = resolveSchedules([]);
    expect(s.map((x) => [x.key, x.intervalMinutes, x.enabled])).toEqual([
      ["aiMeterReading", 10, true],
      ["whatsappRecovery", 30, true],
      ["jobLogPrune", 60, true],
    ]);
  });
  it("is due only when enabled and interval elapsed", () => {
    const base = { intervalMinutes: 10, enabled: true };
    expect(isDue({ ...base }, 1000)).toBe(true);
    expect(isDue({ ...base, lastRunAt: 0 }, 5 * 60_000)).toBe(false);
    expect(isDue({ ...base, lastRunAt: 0 }, 10 * 60_000)).toBe(true);
    expect(isDue({ ...base, enabled: false }, 10 ** 9)).toBe(false);
  });
  it("validates intervals", () => {
    expect(isValidInterval(1)).toBe(true);
    expect(isValidInterval(1440)).toBe(true);
    expect(isValidInterval(0)).toBe(false);
    expect(isValidInterval(1.5)).toBe(false);
    expect(isValidInterval(1441)).toBe(false);
  });
});
