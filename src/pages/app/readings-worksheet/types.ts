import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type WRow = FunctionReturnType<typeof api.readings.worksheet>["page"][number];

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
