// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { internal } from "../_generated/api";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const { billId, tenantId, clientId, collectorId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Demo remaining due",
      createdAt: 1,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Demo client",
      address: "Site",
      code: "CL-DEMO-DUE",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const collectorId = await ctx.db.insert("users", {
      tenantId,
      role: "tenant_admin",
    });
    const billId = await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 1_000,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    return { tenantId, clientId, collectorId, billId };
  });
  return { t, tenantId, clientId, collectorId, billId };
}

describe("demo seeder remaining bill due", () => {
  it("subtracts pending and approved reservations while ignoring rejected rows", async () => {
    const { t, tenantId, clientId, collectorId, billId } = await setup();
    await t.run(async (ctx) => {
      for (const [status, amount] of [
        ["pending", 200],
        ["approved", 300],
        ["rejected", 700],
      ] as const) {
        await ctx.db.insert("payments", {
          tenantId,
          clientId,
          billId,
          amount,
          currency: "USD",
          method: "cash",
          status,
          collectedBy: collectorId,
          createdAt: 2,
        });
      }
    });

    await expect(
      t.query(internal.demoData.billRemainingDueInternal, { billId }),
    ).resolves.toBe(500);
  });

  it("returns zero rather than a partial due when reservation history exceeds its bound", async () => {
    const { t, tenantId, clientId, collectorId, billId } = await setup();
    await t.run(async (ctx) => {
      for (let index = 0; index < 201; index += 1) {
        await ctx.db.insert("payments", {
          tenantId,
          clientId,
          billId,
          amount: 1,
          currency: "USD",
          method: "cash",
          status: "pending",
          collectedBy: collectorId,
          createdAt: index + 2,
        });
      }
    });

    await expect(
      t.query(internal.demoData.billRemainingDueInternal, { billId }),
    ).resolves.toBe(0);
  });

  it("rejects inconsistent tenant or currency reservations", async () => {
    const { t, tenantId, clientId, collectorId, billId } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("payments", {
        tenantId,
        clientId,
        billId,
        amount: 100,
        currency: "LBP",
        method: "cash",
        status: "approved",
        collectedBy: collectorId,
        createdAt: 2,
      });
    });

    await expect(
      t.query(internal.demoData.billRemainingDueInternal, { billId }),
    ).rejects.toThrow(/reservation is inconsistent/);
  });
});
