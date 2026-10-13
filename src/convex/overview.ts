import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireTenantId } from "./roles";
import { ROLES } from "./schema";

/** Small role-safe counts for the staff Overview; never returns client PII or cabinet details. */
export const summary = query({
  args: {},
  returns: v.object({
    activeClients: v.number(),
    cabinetCount: v.number(),
    attentionCabinets: v.number(),
  }),
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { activeClients: 0, cabinetCount: 0, attentionCabinets: 0 };
    }

    const [clients, cabinets] = await Promise.all([
      ctx.db
        .query("clients")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect(),
      ctx.db
        .query("cabinets")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect(),
    ]);
    return {
      activeClients: clients.filter((client) => client.status === "active").length,
      cabinetCount: cabinets.length,
      attentionCabinets: cabinets.filter((cabinet) => cabinet.status !== "operational").length,
    };
  },
});
