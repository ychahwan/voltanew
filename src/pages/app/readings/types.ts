import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Reading = FunctionReturnType<typeof api.readings.listByPeriodPage>["page"][number];
export type SwitchOption = FunctionReturnType<typeof api.readings.searchActiveConsumptionSwitches>[number];
