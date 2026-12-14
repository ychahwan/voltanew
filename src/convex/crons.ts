import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Convex cron definitions are static, so a single cheap per-minute dispatcher
// starts the AI-upload worker, WhatsApp recovery and log pruning according to
// the intervals a platform admin configures on the Cron Jobs page
// (jobSchedules table; defaults 10 / 10 / 60 minutes). Human-review flow and
// at-least-once delivery semantics are unchanged.
crons.interval(
  "dispatch scheduled jobs",
  { minutes: 1 },
  internal.jobSchedules.tick,
  {},
);

export default crons;
