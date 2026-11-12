// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup(
  role: "tenant_admin" | "collector",
  paymentTenant = "local",
) {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);
  const ids = await t.run(async (ctx) => {
    const localTenant = await ctx.db.insert("tenants", {
      name: "Local tenant",
      createdAt: 1,
    });
    const foreignTenant = await ctx.db.insert("tenants", {
      name: "Foreign tenant",
      createdAt: 1,
    });
    const userId = await ctx.db.insert("users", {
      role,
      tenantId: localTenant,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId: paymentTenant === "local" ? localTenant : foreignTenant,
      name: "Client",
      address: "Address",
      code: "CL-000001",
      status: "active",
      balanceDue: 100,
      createdAt: 1,
    });
    const billId = await ctx.db.insert("bills", {
      tenantId: paymentTenant === "local" ? localTenant : foreignTenant,
      clientId,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    const paymentId = await ctx.db.insert("payments", {
      tenantId: paymentTenant === "local" ? localTenant : foreignTenant,
      billId,
      clientId,
      amount: 50,
      currency: "USD",
      method: "cash",
      status: "pending",
      collectedBy: userId,
      createdAt: 1,
    });
    return { userId, paymentId, clientId };
  });
  return { t, ...ids };
}

describe("payment rejection authorization in Convex runtime", () => {
  it("denies non-admins and foreign-tenant admins from changing approved status", async () => {
    const unauthorized = await setup("collector");
    await unauthorized.t.run(async (ctx) =>
      ctx.db.patch(unauthorized.paymentId, { status: "approved" }),
    );
    await expect(
      unauthorized.t
        .withIdentity({ subject: unauthorized.userId })
        .mutation(api.payments.changeApprovedStatus, {
          id: unauthorized.paymentId,
          status: "pending",
        }),
    ).rejects.toThrow(/Forbidden/);
    const foreign = await setup("tenant_admin", "foreign");
    await foreign.t.run(async (ctx) =>
      ctx.db.patch(foreign.paymentId, { status: "approved" }),
    );
    await expect(
      foreign.t
        .withIdentity({ subject: foreign.userId })
        .mutation(api.payments.changeApprovedStatus, {
          id: foreign.paymentId,
          status: "rejected",
        }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      foreign.t.run(async (ctx) => ctx.db.get(foreign.paymentId)),
    ).resolves.toMatchObject({ status: "approved" });
    await expect(
      foreign.t.run(async (ctx) => ctx.db.query("events").collect()),
    ).resolves.toHaveLength(0);
  });

  it.each(["pending", "rejected"] as const)(
    "allows an admin to move an approved collection to %s and recalculates financial state",
    async (status) => {
      const { t, userId, paymentId, clientId } = await setup("tenant_admin");
      await t.run(async (ctx) => {
        const payment = await ctx.db.get(paymentId);
        if (!payment) throw new Error("Missing payment fixture");
        await ctx.db.patch(paymentId, { status: "approved" });
        await ctx.db.patch(payment.billId, { status: "partial" });
        await ctx.db.patch(clientId, { balanceDue: 50 });
      });

      await t
        .withIdentity({ subject: userId })
        .mutation(api.payments.changeApprovedStatus, { id: paymentId, status });
      const result = await t.run(async (ctx) => ({
        payment: await ctx.db.get(paymentId),
        bill: await ctx.db.get((await ctx.db.get(paymentId))!.billId),
        client: await ctx.db.get(clientId),
        events: await ctx.db.query("events").collect(),
      }));
      expect(result.payment).toMatchObject({ status, reviewedBy: userId });
      expect(result.bill?.status).toBe("open");
      expect(result.client?.balanceDue).toBe(100);
      expect(result.events).toContainEqual(
        expect.objectContaining({
          type: "payment.status_changed",
          entityId: paymentId,
          actorId: userId,
          summary: `Collection status changed from approved to ${status}`,
        }),
      );
    },
  );

  it("allows an authorized tenant admin and records the rejection reason", async () => {
    const { t, userId, paymentId } = await setup("tenant_admin");

    await t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
      id: paymentId,
      reason: "Receipt could not be verified",
    });

    const result = await t.run(async (ctx) => ({
      payment: await ctx.db.get(paymentId),
      events: await ctx.db.query("events").collect(),
    }));
    expect(result.payment).toMatchObject({
      status: "rejected",
      note: "Receipt could not be verified",
      reviewedBy: userId,
    });
    expect(result.events).toContainEqual(
      expect.objectContaining({
        tenantId: result.payment?.tenantId,
        type: "payment.rejected",
        entityId: paymentId,
        actorId: userId,
        summary: "Collection rejected: Receipt could not be verified",
      }),
    );
  });

  it("denies a collector without changing payment or audit state", async () => {
    const { t, userId, paymentId } = await setup("collector");

    await expect(
      t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
        id: paymentId,
      }),
    ).rejects.toThrow(/Forbidden/);

    await expect(
      t.run(async (ctx) => ctx.db.get(paymentId)),
    ).resolves.toMatchObject({
      status: "pending",
    });
    await expect(
      t.run(async (ctx) => ctx.db.query("events").collect()),
    ).resolves.toHaveLength(0);
  });

  it("denies a tenant admin from rejecting another tenant's payment", async () => {
    const { t, userId, paymentId } = await setup("tenant_admin", "foreign");

    await expect(
      t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
        id: paymentId,
      }),
    ).rejects.toThrow(/wrong tenant/);

    await expect(
      t.run(async (ctx) => ctx.db.get(paymentId)),
    ).resolves.toMatchObject({
      status: "pending",
    });
    await expect(
      t.run(async (ctx) => ctx.db.query("events").collect()),
    ).resolves.toHaveLength(0);
  });

  it("fails closed when an existing bill belongs to another tenant", async () => {
    const { t, userId, paymentId } = await setup("tenant_admin");
    const foreignBillId = await t.run(async (ctx) => {
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Unexpected foreign tenant",
        createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Address",
        code: "CL-FOREIGN",
        status: "active",
        balanceDue: 100,
        createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId: foreignTenantId,
        clientId: foreignClientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 100,
        status: "open",
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.patch(paymentId, { billId });
      return billId;
    });

    await expect(
      t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
        id: paymentId,
      }),
    ).rejects.toThrow(/relationship is inconsistent/);

    await expect(
      t.run(async (ctx) => ctx.db.get(paymentId)),
    ).resolves.toMatchObject({
      billId: foreignBillId,
      status: "pending",
    });
    await expect(
      t.run(async (ctx) => ctx.db.query("events").collect()),
    ).resolves.toHaveLength(0);
  });

  it("still permits rejection of a pending payment with a deleted bill", async () => {
    const { t, userId, paymentId } = await setup("tenant_admin");
    await t.run(async (ctx) => {
      const payment = await ctx.db.get(paymentId);
      if (payment) await ctx.db.delete(payment.billId);
    });

    await t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
      id: paymentId,
    });

    await expect(
      t.run(async (ctx) => ctx.db.get(paymentId)),
    ).resolves.toMatchObject({
      status: "rejected",
    });
  });

  it("blocks rejection after the linked client is archived", async () => {
    const { t, userId, paymentId, clientId } = await setup("tenant_admin");
    await t.run(async (ctx) => {
      await ctx.db.patch(clientId, { status: "archived" });
    });

    await expect(
      t.withIdentity({ subject: userId }).mutation(api.payments.reject, {
        id: paymentId,
      }),
    ).rejects.toThrow(/archived clients/i);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(paymentId)).toMatchObject({ status: "pending" });
      expect(await ctx.db.query("events").collect()).toHaveLength(0);
    });
  });
});
