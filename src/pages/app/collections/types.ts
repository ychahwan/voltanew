import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Payment = FunctionReturnType<
  typeof api.payments.listWithBillPage
>["page"][number];
