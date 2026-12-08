import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type PriceChange = FunctionReturnType<typeof api.events.settingsChangesPage>["page"][number];

/** Filter kinds derived from the audit summary prefixes written by settings.update. */
export const KIND_OPTIONS = [
  { value: "kwh", label: "Price per kWh", prefix: "Price per kWh" },
  { value: "cable", label: "Default cable price", prefix: "Default cable price" },
  { value: "usdlbp", label: "USD → LBP rate", prefix: "USD → LBP" },
  { value: "tva", label: "TVA", prefix: "TVA" },
  { value: "fixed", label: "Fixed cost per switch", prefix: "Fixed cost per switch" },
  {
    value: "switchtypes",
    label: "Switch types and fixed prices",
    prefix: "Switch types and fixed prices",
  },
] as const;

/** Group a "Name: old → new unit" summary into (name, from, to). */
export function parseChange(summary: string): { name: string; from: string; to: string } {
  const idx = summary.indexOf(": ");
  const name = idx >= 0 ? summary.slice(0, idx) : "Change";
  const rest = idx >= 0 ? summary.slice(idx + 2) : summary;
  const arrow = rest.split(" → ");
  return { name, from: arrow[0] ?? "", to: arrow[1] ?? "" };
}

/** Predefined accent per change kind — matches the app's badge vocabulary. */
export function kindClasses(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("kwh"))
    return "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300";
  if (n.includes("lbp") || n.includes("usd"))
    return "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300";
  if (n.includes("tva"))
    return "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300";
  return "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
}

export function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
