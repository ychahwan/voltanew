import { ROLES } from "../convex/schema";

/** UI visibility only; `demo.createDummyData` enforces this role server-side. */
export function canLoadDemoData(role: string | null | undefined): boolean {
  return role === ROLES.PLATFORM_ADMIN;
}
