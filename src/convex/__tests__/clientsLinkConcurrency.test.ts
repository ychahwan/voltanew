// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

async function createLinkFixture() {
  const t = convexTest(schema, modules);
  const fixture = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Concurrent client links",
      createdAt: 1,
    });
    const operatorId = await ctx.db.insert("users", {
      tenantId,
      role: "office_operator",
      phone: "+15550000001",
    });
    const customerId = await ctx.db.insert("users", {
      tenantId,
      role: "customer",
      phone: "+15550000002",
    });
    const clientIds: Id<"clients">[] = [];
    for (let index = 0; index < 2; index += 1) {
      clientIds.push(
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index + 1}`,
          address: "Address",
          code: `CL-LINK-RACE-${index + 1}`,
          status: "active",
          balanceDue: 0,
          createdAt: index + 1,
        }),
      );
    }
    return { tenantId, operatorId, customerId, clientIds };
  });
  return { t, fixture };
}

async function expectOneClientLinked(
  t: Awaited<ReturnType<typeof createLinkFixture>>["t"],
  customerId: Id<"users">,
): Promise<void> {
  const clients = await t.run((ctx) =>
    ctx.db
      .query("clients")
      .withIndex("by_user", (q) => q.eq("userId", customerId))
      .collect(),
  );
  expect(clients).toHaveLength(1);
  expect(clients[0]?.userId).toBe(customerId);
}

describe("client portal link concurrency", () => {
  it("does not attach one customer account to two clients via public links", async () => {
    const { t, fixture } = await createLinkFixture();
    const operator = t.withIdentity({ subject: fixture.operatorId });

    const outcomes = await Promise.allSettled(
      fixture.clientIds.map((id) =>
        operator.mutation(api.clients.linkUser, {
          id,
          phone: "+15550000002",
        }),
      ),
    );

    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
    await expectOneClientLinked(t, fixture.customerId);
    const linkEvents = await t.run((ctx) =>
      ctx.db
        .query("events")
        .withIndex("by_tenant_type", (q) =>
          q
            .eq("tenantId", fixture.tenantId)
            .eq("type", "client.portal_linked"),
        )
        .collect(),
    );
    expect(linkEvents).toHaveLength(1);
  });

  it("does not attach one customer account to two clients via the internal seed link", async () => {
    const { t, fixture } = await createLinkFixture();

    const outcomes = await Promise.allSettled(
      fixture.clientIds.map((clientId) =>
        t.mutation(internal.clients.linkUserInternal, {
          clientId,
          userId: fixture.customerId,
        }),
      ),
    );

    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
    await expectOneClientLinked(t, fixture.customerId);
  });
});
