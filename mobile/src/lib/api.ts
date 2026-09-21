/**
 * Re-export of the Convex generated API + selected schema types.
 *
 * IMPORTANT: this module imports ONLY generated + type-only artifacts:
 * - `_generated/api` is a runtime proxy (imports just `convex/server`) — safe
 *   for React Native bundles.
 * - `Doc`/`Id`/`Role` are compile-time types (erased at runtime).
 *
 * Never import values from backend modules like `../src/convex/schema` here —
 * they pull in Node-only server code (`@convex-dev/auth/server`) which cannot
 * run in the mobile bundle.
 */
import { api as generatedApi } from "../../../src/convex/_generated/api";
import type { Doc, Id } from "../../../src/convex/_generated/dataModel";

export const api = generatedApi;
export type { Doc, Id };

/** Role vocabulary mirrored from src/convex/schema.ts (kept in sync manually). */
export const ROLES = {
  PLATFORM_ADMIN: "platform_admin",
  TENANT_ADMIN: "tenant_admin",
  OFFICE_OPERATOR: "office_operator",
  FIELD_OPERATOR: "field_operator",
  COLLECTOR: "collector",
  CUSTOMER: "customer",
} as const;

export type Role =
  | "platform_admin"
  | "tenant_admin"
  | "office_operator"
  | "field_operator"
  | "collector"
  | "customer";
