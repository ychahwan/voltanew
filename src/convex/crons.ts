import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Convex discovers recurring schedules from this module. Keep the upload
// processor's established one-per-minute cadence and human-review flow.
crons.interval(
  "process AI meter uploads",
  { minutes: 10 },
  internal.aiReading.processOneUpload,
  {},
);

// Recover pending outbound messages after a worker interruption. Dispatch
// claims prevent overlapping workers; provider acceptance followed by a lost
// response remains at-least-once and is documented as a delivery limitation.
crons.interval(
  "recover pending WhatsApp reminders",
  { minutes: 10 },
  internal.whatsapp.retryPendingSweep,
  {},
);

crons.interval("prune job logs", { hours: 1 }, internal.jobLogs.pruneOld, {});

export default crons;
