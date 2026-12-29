import type { FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";

export type TvCable = FunctionReturnType<
  typeof api.network.tvCablePage
>["page"][number];
export type Switch = FunctionReturnType<typeof api.network.switchPage>["page"][number];
export type PricingMode = "official" | "fixed" | "percent";
export type AssetStatus = "active" | "suspended" | "archived";
export type CableForm = {
  activationDate?: string;
  clientId: Id<"clients"> | "";
  cabinetId: Id<"cabinets"> | "";
  code: string;
  price: string;
  priceMode: PricingMode;
  percentOf: string;
  status: AssetStatus;
};
export type SwitchForm = CableForm & {
  cableCode: string;
  type: string;
  billingMode: "fixed" | "consumption";
};

export const EMPTY_CABLES: TvCable[] = [];
export const EMPTY_SWITCHES: Switch[] = [];

export function isPricingMode(value: string): value is PricingMode {
  return value === "official" || value === "fixed" || value === "percent";
}

export function isAssetStatus(value: string): value is AssetStatus {
  return value === "active" || value === "suspended" || value === "archived";
}

export function isBillingMode(value: string): value is "fixed" | "consumption" {
  return value === "fixed" || value === "consumption";
}

// Switch-type options come from the tenant's dynamic catalog
// (settings.switchTypes, edited in Settings → Electricity) plus any legacy
// label still present on existing switches.

export const CABLE_STATUS_STYLE: Record<string, string> = {
  active:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  suspended:
    "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  archived: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};
export const ASSET_STATUSES = ["active", "suspended", "archived"] as const;
export const SWITCH_BILLING_MODES = ["fixed", "consumption"] as const;
