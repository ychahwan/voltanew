// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
    const office = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const field = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA });
    const collector = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const customer = await ctx.db.insert("users", { role: "customer", tenantId: tenantA });
    const templateA = await ctx.db.insert("messageTemplates", {
      tenantId: tenantA,
      name: "Tenant A reminder",
      body: "Hello {{name}}",
      createdAt: 1,
    });
    const templateB = await ctx.db.insert("messageTemplates", {
      tenantId: tenantB,
      name: "Tenant B reminder",
      body: "Hello {{name}}",
      createdAt: 2,
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA,
      code: "CL-A",
      name: "Client A",
      address: "Tenant A address",
      status: "active",
      phone: "+96170123456",
      balanceDue: 0,
      createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB,
      code: "CL-B",
      name: "Client B",
      address: "Tenant B address",
      status: "active",
      phone: "+96170987654",
      balanceDue: 0,
      createdAt: 2,
    });
    return { office, field, collector, customer, templateA, templateB, clientA, clientB };
  });
  return { t, ids };
}

describe("WhatsApp public action authorization", () => {
  it("rejects unauthenticated calls and roles without client-management access before queue writes", async () => {
    const { t, ids } = await fixture();
    const args = {
      templateId: ids.templateA,
      audience: "individual" as const,
      clientIds: [ids.clientA],
    };

    await expect(t.action(api.whatsapp.sendRemindersAction, args)).rejects.toThrow(/not authenticated/i);
    for (const userId of [ids.field, ids.collector, ids.customer]) {
      await expect(t.withIdentity({ subject: userId }).action(api.whatsapp.sendRemindersAction, args))
        .rejects.toThrow(/forbidden/i);
    }

    await t.run(async (ctx) => {
      expect(await ctx.db.query("messageLog").collect()).toHaveLength(0);
    });
  });

  it("rejects foreign tenant templates and clients through the public action", async () => {
    const { t, ids } = await fixture();
    const office = t.withIdentity({ subject: ids.office });

    await expect(office.action(api.whatsapp.sendRemindersAction, {
      templateId: ids.templateB,
      audience: "individual",
      clientIds: [ids.clientA],
    })).rejects.toThrow(/template not found/i);
    await expect(office.action(api.whatsapp.sendRemindersAction, {
      templateId: ids.templateA,
      audience: "individual",
      clientIds: [ids.clientB],
    })).rejects.toThrow(/unavailable/i);

    await t.run(async (ctx) => {
      expect(await ctx.db.query("messageLog").collect()).toHaveLength(0);
    });
  });
});
