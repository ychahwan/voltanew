import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

/** Recompute the cached outstanding balance; pending collections are not money received. */
export async function recalculateClientBalance(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
): Promise<number> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }

  const [bills, payments] = await Promise.all([
    ctx.db.query("bills").withIndex("by_client_period", (q) =>
      q.eq("clientId", clientId),
    ).collect(),
    ctx.db.query("payments").withIndex("by_client", (q) =>
      q.eq("clientId", clientId),
    ).collect(),
  ]);

  const dueByBill = new Map(
    bills
      .filter((bill) => bill.tenantId === tenantId && bill.status !== "void")
      .map((bill) => [bill._id, bill.total]),
  );
  for (const payment of payments) {
    if (
      payment.tenantId !== tenantId ||
      payment.status !== "approved" ||
      !dueByBill.has(payment.billId)
    ) continue;
    dueByBill.set(
      payment.billId,
      Math.max(0, (dueByBill.get(payment.billId) ?? 0) - payment.amount),
    );
  }

  const balanceDue = [...dueByBill.values()].reduce((sum, due) => sum + due, 0);
  await ctx.db.patch(clientId, { balanceDue });
  return balanceDue;
}
