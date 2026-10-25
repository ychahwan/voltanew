import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Convex discovers recurring schedules from this module. Keep the upload
// processor's established one-per-minute cadence and human-review flow.
crons.interval(
  "process AI meter uploads",
  { minutes: 1 },
  internal.aiReading.processOneUpload,
  {},
);

export default crons;
