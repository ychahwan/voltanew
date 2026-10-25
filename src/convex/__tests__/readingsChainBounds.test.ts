// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";
import {
  MAX_READING_CHAIN_ROWS,
  recalculateSwitchReadingChain,
  writeReadingWithChain,
} from "../readings";

describe("meter reading chain bounds", () => {
  it("keeps the surviving chain consistent when removal races with a later correction", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "readingPeriodCounts");
    const fixture = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Concurrent corrections",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Client",
        address: "Address",
        code: "CL-CONCURRENT-CORRECTION",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Cabinet",
        code: "EL-CONCURRENT-CORRECTION",
        location: "Address",
        status: "operational",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId,
        code: "SW-CONCURRENT-CORRECTION",
        cableCode: "CB-CONCURRENT-CORRECTION",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      const readingIds: Id<"readings">[] = [];
      for (const [month, prevValue, currValue] of [
        [1, 0, 100],
        [2, 100, 200],
        [3, 200, 300],
      ]) {
        readingIds.push(
          await ctx.db.insert("readings", {
            tenantId,
            clientId,
            switchId,
            year: 2026,
            month,
            prevValue,
            currValue,
            kwh: currValue - prevValue,
            recordedBy: adminId,
            createdAt: month,
          }),
        );
      }
      return { adminId, switchId, readingIds };
    });
    const admin = t.withIdentity({ subject: fixture.adminId });

    const results = await Promise.allSettled([
      admin.mutation(api.readings.remove, { id: fixture.readingIds[1] }),
      admin.mutation(api.readings.update, {
        id: fixture.readingIds[2],
        currValue: 350,
      }),
    ]);

    expect(results.map((result) => result.status)).toEqual([
      "fulfilled",
      "fulfilled",
    ]);
    const chain = await t.run(async (ctx) =>
      ctx.db
        .query("readings")
        .withIndex("by_switch_period", (q) =>
          q.eq("switchId", fixture.switchId),
        )
        .collect(),
    );
    const ordered = chain.sort(
      (left, right) => left.year - right.year || left.month - right.month,
    );
    expect(
      ordered.map(({ month, prevValue, currValue, kwh }) => ({
        month,
        prevValue,
        currValue,
        kwh,
      })),
    ).toEqual([
      { month: 1, prevValue: 0, currValue: 100, kwh: 100 },
      { month: 3, prevValue: 100, currValue: 350, kwh: 250 },
    ]);
  });

  it("keeps the chronological chain consistent when adjacent periods are recorded concurrently", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "readingPeriodCounts");
    const { adminId, switchId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Concurrent readings",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Client",
        address: "Address",
        code: "CL-CONCURRENT-READING",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Cabinet",
        code: "EL-CONCURRENT-READING",
        location: "Address",
        status: "operational",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId,
        code: "SW-CONCURRENT-READING",
        cableCode: "CB-CONCURRENT-READING",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("readings", {
        tenantId,
        clientId,
        switchId,
        year: 2026,
        month: 1,
        prevValue: 0,
        currValue: 100,
        kwh: 100,
        recordedBy: adminId,
        createdAt: 1,
      });
      return { adminId, switchId };
    });
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.allSettled([
      admin.mutation(api.readings.record, {
        switchId,
        year: 2026,
        month: 2,
        currValue: 150,
      }),
      admin.mutation(api.readings.record, {
        switchId,
        year: 2026,
        month: 3,
        currValue: 175,
      }),
    ]);

    expect(
      results.map((result) =>
        result.status === "rejected" ? String(result.reason) : result.status,
      ),
    ).toEqual(["fulfilled", "fulfilled"]);
    const chain = await t.run(async (ctx) =>
      ctx.db
        .query("readings")
        .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
        .collect(),
    );
    const ordered = chain.sort(
      (left, right) => left.year - right.year || left.month - right.month,
    );
    expect(
      ordered.map(({ month, prevValue, currValue, kwh }) => ({
        month,
        prevValue,
        currValue,
        kwh,
      })),
    ).toEqual([
      { month: 1, prevValue: 0, currValue: 100, kwh: 100 },
      { month: 2, prevValue: 100, currValue: 150, kwh: 50 },
      { month: 3, prevValue: 150, currValue: 175, kwh: 25 },
    ]);
  });

  it("rejects an oversized chain before writing or rebasing any readings", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, clientId, switchId, userId } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Tenant",
          createdAt: 1,
        });
        const userId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId,
        });
        const clientId = await ctx.db.insert("clients", {
          tenantId,
          name: "Client",
          address: "Address",
          code: "CL-CHAIN",
          status: "active",
          balanceDue: 0,
          createdAt: 1,
        });
        const cabinetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "Cabinet",
          code: "EL-CHAIN",
          location: "Address",
          status: "operational",
        });
        const switchId = await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: "SW-CHAIN",
          cableCode: "CB-CHAIN",
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
        for (let index = 0; index < MAX_READING_CHAIN_ROWS + 1; index += 1) {
          await ctx.db.insert("readings", {
            tenantId,
            clientId,
            switchId,
            year: 1900 + Math.floor(index / 12),
            month: (index % 12) + 1,
            prevValue: index,
            currValue: index + 1,
            kwh: 1,
            recordedBy: userId,
            createdAt: index,
          });
        }
        return { tenantId, clientId, switchId, userId };
      },
    );

    await expect(
      t.run((ctx) =>
        writeReadingWithChain(ctx, {
          tenantId,
          clientId,
          switchId,
          year: 2100,
          month: 1,
          currValue: MAX_READING_CHAIN_ROWS + 2,
          recordedBy: userId,
        }),
      ),
    ).rejects.toThrow(/safe one-operation recalculation limit/);
    await expect(
      t.run((ctx) => recalculateSwitchReadingChain(ctx, switchId)),
    ).rejects.toThrow(/safe one-operation recalculation limit/);

    const after = await t.run(async (ctx) => ({
      count: (
        await ctx.db
          .query("readings")
          .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
          .take(MAX_READING_CHAIN_ROWS + 1)
      ).length,
      last: await ctx.db
        .query("readings")
        .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
        .order("desc")
        .first(),
    }));
    expect(after.count).toBe(MAX_READING_CHAIN_ROWS + 1);
    expect(after.last?.currValue).toBe(MAX_READING_CHAIN_ROWS + 1);
  });
});
