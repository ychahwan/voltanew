import { defineApp } from "convex/server";
import aggregate from "@convex-dev/aggregate/convex.config.js";
import migrations from "@convex-dev/migrations/convex.config.js";

const app = defineApp();
app.use(aggregate, { name: "clientCounts" });
app.use(aggregate, { name: "cabinetCounts" });
app.use(aggregate, { name: "tvCableCounts" });
app.use(aggregate, { name: "switchCounts" });
app.use(aggregate, { name: "readingPeriodCounts" });
app.use(aggregate, { name: "paymentTotals" });
app.use(migrations);

export default app;
