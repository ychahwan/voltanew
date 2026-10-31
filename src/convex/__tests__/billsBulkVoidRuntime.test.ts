// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import type { FunctionReturnType } from "convex/server";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

type VoidPage = FunctionReturnType<typeof api.bills.voidAllForPeriod>;

describe("paginated bill voiding through the registered Convex mutation", () => {
  it("walks open then partial pages and preserves paid, reserved, and archived-client bills", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Bulk void tenant",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const activeClientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Active client",
        address: "Address",
        code: "CL-VOID-ACTIVE",
        status: "active",
        balanceDue: 1_000,
        createdAt: 1,
      });
      const archivedClientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Archived client",
        address: "Address",
        code: "CL-VOID-ARCHIVED",
        status: "archived",
        balanceDue: 75,
        createdAt: 2,
      });
      const insertBill = (clientId: typeof activeClientId, sequence: number, total: number, status: "open" | "partial" | "paid") =>
        ctx.db.insert("bills", {
          tenantId,
          clientId,
          year: 2026,
          month: 10,
          currency: "USD",
          lines: [],
          total,
          status,
          createdAt: sequence,
          updatedAt: sequence,
        });
      const eligibleOpen = [
        await insertBill(activeClientId, 1, 100, "open"),
        await insertBill(activeClientId, 2, 200, "open"),
      ];
      const eligiblePartial = await insertBill(activeClientId, 3, 300, "partial");
      const reservedBill = await insertBill(activeClientId, 4, 400, "open");
      const archivedBill = await insertBill(archivedClientId, 5, 75, "open");
      const paidBill = await insertBill(activeClientId, 6, 20, "paid");
      const pendingPaymentId = await ctx.db.insert("payments", {
        tenantId,
        billId: reservedBill,
        clientId: activeClientId,
        amount: 50,
        currency: "USD",
        method: "cash",
        status: "pending",
        collectedBy: adminId,
        createdAt: 7,
      });
      await ctx.db.insert("payments", {
        tenantId,
        billId: paidBill,
        clientId: activeClientId,
        amount: 20,
        currency: "USD",
        method: "cash",
        status: "approved",
        collectedBy: adminId,
        reviewedBy: adminId,
        reviewedAt: 8,
        createdAt: 8,
      });
      return {
        tenantId,
        adminId,
        activeClientId,
        archivedClientId,
        eligibleOpen,
        eligiblePartial,
        reservedBill,
        archivedBill,
        paidBill,
        pendingPaymentId,
      };
    });
    const admin = t.withIdentity({ subject: ids.adminId });

    let pass: "open" | "partial" = "open";
    let cursor: string | undefined;
    let more = true;
    let calls = 0;
    let skippedWithPayments = 0;
    let skippedArchivedClients = 0;
    while (more) {
      const page: VoidPage = await admin.mutation(api.bills.voidAllForPeriod, {
        year: 2026,
        month: 10,
        maxBills: 1,
        pass,
        ...(cursor ? { cursor } : {}),
      });
      calls += 1;
      skippedWithPayments += page.skippedWithPayments;
      skippedArchivedClients += page.skippedArchivedClients;
      more = page.more;
      if (page.nextPass) pass = page.nextPass;
      cursor = page.nextCursor ?? undefined;
      expect(calls).toBeLessThanOrEqual(10);
    }

    const state = await t.run(async (ctx) => ({
      openBills: await Promise.all(ids.eligibleOpen.map((id) => ctx.db.get(id))),
      partialBill: await ctx.db.get(ids.eligiblePartial),
      reservedBill: await ctx.db.get(ids.reservedBill),
      archivedBill: await ctx.db.get(ids.archivedBill),
      paidBill: await ctx.db.get(ids.paidBill),
      activeClient: await ctx.db.get(ids.activeClientId),
      archivedClient: await ctx.db.get(ids.archivedClientId),
      pendingPayment: await ctx.db.get(ids.pendingPaymentId),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) =>
        q.eq("tenantId", ids.tenantId),
      ).collect(),
    }));

    expect(state.openBills.map((bill) => bill?.status)).toEqual(["void", "void"]);
    expect(state.partialBill?.status).toBe("void");
    expect(state.reservedBill?.status).toBe("open");
    expect(state.archivedBill?.status).toBe("open");
    expect(state.paidBill?.status).toBe("paid");
    expect(state.activeClient?.balanceDue).toBe(400);
    expect(state.archivedClient?.balanceDue).toBe(75);
    expect(state.pendingPayment?.status).toBe("pending");
    expect(skippedWithPayments).toBe(1);
    expect(skippedArchivedClients).toBe(1);
    expect(state.events.filter((event) => event.type === "bill.voided")).toHaveLength(3);
  });
});
