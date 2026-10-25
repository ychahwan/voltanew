import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

/** Resolve a customer portal account only within its authenticated tenant.
 * The two-row cap fails closed on duplicate legacy links instead of choosing
 * an arbitrary client or scanning the customer/tenant directory. */
export async function linkedClientForCustomer(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
) {
  const rows = await ctx.db.query("clients")
    .withIndex("by_tenant_user", (q) => q.eq("tenantId", tenantId).eq("userId", userId))
    .take(2);
  return rows.length === 1 ? rows[0] : null;
}
