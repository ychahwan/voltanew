import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireTenantId } from "./roles";
import { ROLES } from "./schema";

/** Small role-safe counts for the staff Overview; never returns client PII or cabinet details. */
export const summary = query({
  args: {},
  returns: v.union(
    v.object({
      available: v.literal(true),
      activeClients: v.number(),
      cabinetCount: v.number(),
      attentionCabinets: v.number(),
    }),
    v.object({ available: v.literal(false) }),
  ),
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { available: true as const, activeClients: 0, cabinetCount: 0, attentionCabinets: 0 };
    }

    const MAX_SUMMARY_ROWS_PER_TABLE = 1_000;
    const [clients, cabinets] = await Promise.all([
      ctx.db
        .query("clients")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(MAX_SUMMARY_ROWS_PER_TABLE + 1),
      ctx.db
        .query("cabinets")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(MAX_SUMMARY_ROWS_PER_TABLE + 1),
    ]);
    if (clients.length > MAX_SUMMARY_ROWS_PER_TABLE || cabinets.length > MAX_SUMMARY_ROWS_PER_TABLE) {
      return { available: false as const };
    }
    return {
      available: true as const,
      activeClients: clients.filter((client) => client.status === "active").length,
      cabinetCount: cabinets.length,
      attentionCabinets: cabinets.filter((cabinet) => cabinet.status !== "operational").length,
    };
  },
});
