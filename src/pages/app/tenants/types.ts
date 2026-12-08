import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type TenantRow = FunctionReturnType<
  typeof api.tenants.listPage
>["page"][number];
export type TenantStatsResult = FunctionReturnType<typeof api.tenantAdmin.stats>;

export const STAT_KEYS = [
  "users",
  "clients",
  "bills",
  "payments",
  "readings",
  "switches",
  "tvCables",
  "cabinets",
  "tasks",
  "expenses",
] as const;
