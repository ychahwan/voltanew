import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Upload = FunctionReturnType<typeof api.aiReading.listUploads>[number];
export type UploadProposal = NonNullable<Upload["proposals"]>[number];
