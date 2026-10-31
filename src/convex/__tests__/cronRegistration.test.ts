import { describe, expect, it } from "vitest";
import crons from "../crons";

describe("Convex cron registration", () => {
  it("registers the AI meter worker through the dedicated cron module", () => {
    expect(crons.isCrons).toBe(true);
    expect(crons.crons["process AI meter uploads"]).toEqual({
      name: "aiReading:processOneUpload",
      args: [{}],
      schedule: { minutes: 1, type: "interval" },
    });
  });

  it("registers recovery for stale WhatsApp reminder deliveries", () => {
    expect(crons.crons["recover pending WhatsApp reminders"]).toEqual({
      name: "whatsapp:retryPendingSweep",
      args: [{}],
      schedule: { minutes: 1, type: "interval" },
    });
  });
});
