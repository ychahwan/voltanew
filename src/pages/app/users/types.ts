import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { ROLES, type Role } from "@/convex/schema";

export type AppUser = FunctionReturnType<typeof api.users.listPage>["page"][number];
export const ASSIGNABLE_ROLES = [
  ROLES.TENANT_ADMIN,
  ROLES.OFFICE_OPERATOR,
  ROLES.FIELD_OPERATOR,
  ROLES.COLLECTOR,
  ROLES.CUSTOMER,
] as const;
export const DIRECTORY_FILTER_ROLES = ASSIGNABLE_ROLES satisfies readonly Role[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
