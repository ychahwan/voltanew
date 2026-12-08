import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type SwitchRow = FunctionReturnType<
  typeof api.cabinets.switchesPage
>["page"][number];
export type CableRow = FunctionReturnType<
  typeof api.cabinets.cablesPage
>["page"][number];
export type UploadRow = FunctionReturnType<
  typeof api.cabinets.uploadsPage
>["page"][number];
export type PricingMode = "official" | "fixed" | "percent";
export const isPricingMode = (value: string): value is PricingMode =>
  value === "official" || value === "fixed" || value === "percent";
export type MappingItem = FunctionReturnType<
  typeof api.network.mappingCandidates
>[number];
export type ClientId = Id<"clients">;
