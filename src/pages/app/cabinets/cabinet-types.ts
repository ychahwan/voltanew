import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Cabinet = FunctionReturnType<
  typeof api.cabinets.directoryPage
>["page"][number];
export type CabinetEditTarget = Pick<
  Cabinet,
  | "_id"
  | "kind"
  | "status"
  | "name"
  | "code"
  | "location"
  | "zone"
  | "parentCabinetId"
  | "gpsLat"
  | "gpsLng"
>;
export type TopologyCabinet = FunctionReturnType<
  typeof api.cabinets.topologyPage
>["page"][number];
export type CabinetOption = FunctionReturnType<
  typeof api.network.searchCabinetOptions
>[number];
export const CABINET_KINDS = ["tv", "electricity", "internet"] as const;
export const CABINET_STATES: Cabinet["status"][] = [
  "operational",
  "maintenance",
  "offline",
];
