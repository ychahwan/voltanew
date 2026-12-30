import { internetPlanForMonth } from "../lib/internet-plan";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, mutation } from "./_generated/server";
import {
  requireTenantId,
  canManageSettings,
  canManageNetwork,
  canViewNetwork,
} from "./roles";
import { ROLES, currencyValidator } from "./schema";
import { validateActivationDate } from "../lib/service-proration";
import { audit } from "./events";

const statusValidator = v.union(
  v.literal("active"),
  v.literal("suspended"),
  v.literal("archived"),
);

export const plans = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canViewNetwork(user);
    if (!tenantId) throw new Error("Select a tenant");
    const rows = await ctx.db
      .query("internetPlans")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(201);
    if (rows.length > 200)
      throw new Error("Internet plan catalog exceeds 200 plans");
    return rows;
  },
});

export const createPlan = mutation({
  args: {
    name: v.string(),
    allowanceGb: v.number(),
    monthlyPrice: v.number(),
    currency: currencyValidator,
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageSettings(user);
    if (!tenantId) throw new Error("Select a tenant");
    if (
      !args.name.trim() ||
      args.name.trim().length > 100 ||
      !Number.isSafeInteger(args.allowanceGb) ||
      args.allowanceGb <= 0 ||
      !Number.isSafeInteger(args.monthlyPrice) ||
      args.monthlyPrice < 0
    )
      throw new Error(
        "Enter a name, positive whole GB allowance and a valid price",
      );
    const id = await ctx.db.insert("internetPlans", {
      ...args,
      name: args.name.trim(),
      tenantId,
      retired: false,
    });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "internet.plan_created",
      entity: "internetPlans",
      entityId: id,
      summary: `Internet plan ${args.name.trim()} created`,
    });
    return id;
  },
});

export const retirePlan = mutation({
  args: { id: v.id("internetPlans") },
  handler: async (ctx, { id }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageSettings(user);
    const plan = await ctx.db.get(id);
    if (!tenantId || !plan || plan.tenantId !== tenantId)
      throw new Error("Plan not found");
    await ctx.db.patch(id, { retired: true });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "internet.plan_retired",
      entity: "internetPlans",
      entityId: id,
      summary: `Internet plan ${plan.name} retired`,
    });
  },
});

export const cables = query({
  args: {
    paginationOpts: paginationOptsValidator,
    clientId: v.optional(v.id("clients")),
    cabinetId: v.optional(v.id("cabinets")),
    search: v.optional(v.string()),
    status: v.optional(statusValidator),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canViewNetwork(user);
    if (!tenantId) throw new Error("Select a tenant");
    if (
      !Number.isInteger(args.paginationOpts.numItems) ||
      args.paginationOpts.numItems < 1 ||
      args.paginationOpts.numItems > 100
    )
      throw new Error("Invalid page size");
    for (const id of [args.clientId, args.cabinetId]) {
      if (id) {
        const resource = await ctx.db.get(id);
        if (!resource || resource.tenantId !== tenantId)
          throw new Error("Resource not found");
      }
    }
    const search = args.search?.trim().toUpperCase();
    if (search && !/^[A-Z0-9-]+$/.test(search)) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const status = args.status;
    const isScoped = Boolean(args.clientId || args.cabinetId);
    const codeToken =
      !isScoped && search && !search.includes("-") && /^[A-Z0-9]{2,}$/.test(search)
        ? search
        : undefined;
    const result = args.clientId
      ? await ctx.db
          .query("internetCables")
          .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
          .paginate(args.paginationOpts)
      : args.cabinetId
        ? await ctx.db
            .query("internetCables")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
            .paginate(args.paginationOpts)
        : codeToken
          ? await ctx.db
              .query("internetCables")
              .withSearchIndex("search_code", (q) => {
                const searchQuery = q
                  .search("code", codeToken)
                  .eq("tenantId", tenantId);
                return status ? searchQuery.eq("status", status) : searchQuery;
              })
              .paginate(args.paginationOpts)
          : await (
              status
                ? ctx.db
                    .query("internetCables")
                    .withIndex("by_tenant_status_code", (q) => {
                      const range = q
                        .eq("tenantId", tenantId)
                        .eq("status", status);
                      return search
                        ? range
                            .gte("code", search)
                            .lt(
                              "code",
                              `${search}${String.fromCharCode(0xffff)}`,
                            )
                        : range;
                    })
                    .order("asc")
                : ctx.db
                    .query("internetCables")
                    .withIndex("by_tenant_code", (q) => {
                      const range = q.eq("tenantId", tenantId);
                      return search
                        ? range
                            .gte("code", search)
                            .lt(
                              "code",
                              `${search}${String.fromCharCode(0xffff)}`,
                            )
                        : range;
                    })
                    .order("asc")
            ).paginate(args.paginationOpts);
    if (result.page.some((cable) => cable.tenantId !== tenantId))
      throw new Error("Invalid Internet cable tenant");
    const filteredRows = isScoped
      ? result.page.filter(
          (cable) =>
            (!status || cable.status === status) &&
            (!search || cable.code.toUpperCase().includes(search)),
        )
      : result.page;
    const currentMonth = new Date().toISOString().slice(0, 7);
    const page = await Promise.all(
      filteredRows.map(async (cable) => {
        const [client, cabinet, plan] = await Promise.all([
          ctx.db.get(cable.clientId),
          ctx.db.get(cable.cabinetId),
          ctx.db.get(internetPlanForMonth(cable, currentMonth)),
        ]);
        if (
          !client ||
          !cabinet ||
          !plan ||
          client.tenantId !== tenantId ||
          cabinet.tenantId !== tenantId ||
          plan.tenantId !== tenantId
        )
          throw new Error("Invalid Internet connection");
        return {
          ...cable,
          clientCode: client.code,
          clientStatus: client.status,
          clientName: `${client.name} ${client.family ?? ""}`.trim(),
          cabinetCode: cabinet.code,
          cabinetZone: cabinet.zone,
          planName: plan.name,
          allowanceGb: plan.allowanceGb,
          monthlyPrice: plan.monthlyPrice,
          priceCurrency: plan.currency ?? "USD",
        };
      }),
    );
    return { ...result, page };
  },
});

/** Single tenant-scoped Internet cable lookup for its detail screen. */
export const getCable = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    canViewNetwork(user);
    if (!tenantId) return null;
    const cableId = ctx.db.normalizeId("internetCables", args.id);
    if (!cableId) return null;
    const cable = await ctx.db.get(cableId);
    if (!cable || cable.tenantId !== tenantId) return null;
    const currentMonth = new Date().toISOString().slice(0, 7);
    const [cabinet, client, plan, allPlans] = await Promise.all([
      ctx.db.get(cable.cabinetId),
      ctx.db.get(cable.clientId),
      ctx.db.get(internetPlanForMonth(cable, currentMonth)),
      ctx.db
        .query("internetPlans")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(201),
    ]);
    const planNames = new Map(
      allPlans.map((entry) => [entry._id, entry.name] as const),
    );
    return {
      ...cable,
      cabinetCode: cabinet?.tenantId === tenantId ? cabinet.code : null,
      clientName:
        client?.tenantId === tenantId
          ? `${client.name} ${client.family ?? ""}`.trim()
          : null,
      clientCode: client?.tenantId === tenantId ? client.code : null,
      clientStatus: client?.tenantId === tenantId ? client.status : null,
      planName: plan?.tenantId === tenantId ? plan.name : null,
      allowanceGb: plan?.tenantId === tenantId ? plan.allowanceGb : null,
      monthlyPrice: plan?.tenantId === tenantId ? plan.monthlyPrice : null,
      priceCurrency: plan?.tenantId === tenantId ? plan.currency ?? "USD" : null,
      planHistory: (cable.planAssignments ?? []).map((entry) => ({
        effectiveMonth: entry.effectiveMonth,
        planId: entry.planId,
        planName: planNames.get(entry.planId) ?? null,
      })),
    };
  },
});

export const createCable = mutation({
  args: {
    clientId: v.id("clients"),
    cabinetId: v.id("cabinets"),
    planId: v.id("internetPlans"),
    code: v.string(),
    activationDate: v.string(),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageNetwork(user);
    if (!tenantId) throw new Error("Select a tenant");
    validateActivationDate(args.activationDate);
    const [client, cabinet, plan] = await Promise.all([
      ctx.db.get(args.clientId),
      ctx.db.get(args.cabinetId),
      ctx.db.get(args.planId),
    ]);
    if (!client || client.tenantId !== tenantId || client.status !== "active")
      throw new Error("Select an active client");
    if (
      !cabinet ||
      cabinet.tenantId !== tenantId ||
      cabinet.kind !== "internet"
    )
      throw new Error("Select an Internet cabinet");
    if (!plan || plan.tenantId !== tenantId || plan.retired)
      throw new Error("Select an available plan");
    const code = args.code.trim().toUpperCase();
    if (!code || code.length > 100) throw new Error("Enter a cable code");
    const duplicate = await ctx.db
      .query("internetCables")
      .withIndex("by_tenant_code", (q) =>
        q.eq("tenantId", tenantId).eq("code", code),
      )
      .unique();
    if (duplicate) throw new Error("Internet cable code already exists");
    const id = await ctx.db.insert("internetCables", {
      ...args,
      code,
      tenantId,
      status: "active",
    });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "internet.cable_created",
      entity: "internetCables",
      entityId: id,
      clientId: args.clientId,
      summary: `Internet cable ${code} created, active from ${args.activationDate}`,
    });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "cabinet.internet_cable_attached",
      entity: "cabinets",
      entityId: args.cabinetId,
      clientId: args.clientId,
      summary: `Internet cable ${code} attached`,
    });
    return id;
  },
});

export const updateCable = mutation({
  args: {
    id: v.id("internetCables"),
    status: v.optional(statusValidator),
    waived: v.optional(v.boolean()),
    activationDate: v.optional(v.string()),
    clientId: v.optional(v.id("clients")),
    cabinetId: v.optional(v.id("cabinets")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageNetwork(user);
    const cable = await ctx.db.get(args.id);
    if (!tenantId || !cable || cable.tenantId !== tenantId)
      throw new Error("Cable not found");
    if (
      args.status !== undefined &&
      cable.status === "archived" &&
      args.status !== "archived"
    )
      throw new Error("Archived cables cannot be reactivated");
    if (args.waived !== undefined) {
      const waiverClient = await ctx.db.get(args.clientId ?? cable.clientId);
      if (!waiverClient || waiverClient.tenantId !== tenantId)
        throw new Error("Cable client is no longer valid in this tenant");
      if (waiverClient.status === "archived")
        throw new Error("Billing waivers are unavailable for archived clients");
    }
    const patch: Partial<typeof cable> = {};
    if (args.status !== undefined) patch.status = args.status;
    if (args.waived !== undefined) patch.waived = args.waived;
    if (args.activationDate !== undefined) {
      validateActivationDate(args.activationDate);
      const earliestChange = cable.planAssignments?.[0]?.effectiveMonth;
      if (earliestChange && args.activationDate.slice(0, 7) > earliestChange) {
        throw new Error(
          `Activation date cannot be after scheduled plan change (${earliestChange})`,
        );
      }
      patch.activationDate = args.activationDate;
    }
    if (args.clientId !== undefined) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId)
        throw new Error("Client not found in your tenant");
      if (client.status === "archived")
        throw new Error("Select a non-archived client");
      patch.clientId = args.clientId;
    }
    if (args.cabinetId !== undefined) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId)
        throw new Error("Cabinet not found in your tenant");
      if (cabinet.kind !== "internet")
        throw new Error("Cable must attach to an Internet cabinet");
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(cable._id, patch);
    const changes: string[] = [];
    if (args.status !== undefined && args.status !== cable.status)
      changes.push(`status ${cable.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (cable.waived ?? false))
      changes.push(args.waived ? "waived from billing" : "waiver removed");
    if (
      args.activationDate !== undefined &&
      args.activationDate !== cable.activationDate
    )
      changes.push(`activation date → ${args.activationDate}`);
    if (args.clientId !== undefined && args.clientId !== cable.clientId)
      changes.push("moved to another client");
    if (args.cabinetId !== undefined && args.cabinetId !== cable.cabinetId)
      changes.push("moved to another cabinet");
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId,
        actorId: user._id,
        type: "internet.cable_updated",
        entity: "internetCables",
        entityId: cable._id,
        clientId: patch.clientId ?? cable.clientId,
        summary: `Internet cable ${cable.code}: ${changes.join(", ")}`,
      });
    }
    if (args.cabinetId !== undefined && args.cabinetId !== cable.cabinetId) {
      await audit(ctx, {
        tenantId,
        actorId: user._id,
        type: "cabinet.internet_cable_detached",
        entity: "cabinets",
        entityId: cable.cabinetId,
        clientId: cable.clientId,
        summary: `Internet cable ${cable.code} detached`,
      });
      await audit(ctx, {
        tenantId,
        actorId: user._id,
        type: "cabinet.internet_cable_attached",
        entity: "cabinets",
        entityId: args.cabinetId,
        clientId: patch.clientId ?? cable.clientId,
        summary: `Internet cable ${cable.code} attached`,
      });
    }
    if (args.clientId !== undefined && args.clientId !== cable.clientId) {
      await audit(ctx, {
        tenantId,
        actorId: user._id,
        type: "client.internet_cable_unmapped",
        entity: "clients",
        entityId: cable.clientId,
        clientId: cable.clientId,
        summary: `Internet cable ${cable.code} moved to another client`,
      });
      await audit(ctx, {
        tenantId,
        actorId: user._id,
        type: "client.internet_cable_mapped",
        entity: "clients",
        entityId: args.clientId,
        clientId: args.clientId,
        summary: `Internet cable ${cable.code} mapped to this client`,
      });
    }
  },
});

export const removeCable = mutation({
  args: { id: v.id("internetCables") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageNetwork(user);
    if (!tenantId) throw new Error("Select a tenant");
    const cable = await ctx.db.get(args.id);
    if (!cable || cable.tenantId !== tenantId)
      throw new Error("Cable not found");
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "internet.cable_removed",
      entity: "internetCables",
      entityId: cable._id,
      clientId: cable.clientId,
      summary: `Internet cable ${cable.code} removed`,
    });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "cabinet.internet_cable_detached",
      entity: "cabinets",
      entityId: cable.cabinetId,
      clientId: cable.clientId,
      summary: `Internet cable ${cable.code} removed from cabinet`,
    });
    await ctx.db.delete(cable._id);
  },
});

export const reassignPlan = mutation({
  args: {
    id: v.id("internetCables"),
    planId: v.id("internetPlans"),
    effectiveMonth: v.string(),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageNetwork(user);
    const cable = await ctx.db.get(args.id);
    const plan = await ctx.db.get(args.planId);
    if (
      !tenantId ||
      !cable ||
      cable.tenantId !== tenantId ||
      !plan ||
      plan.tenantId !== tenantId ||
      plan.retired
    )
      throw new Error("Select a cable and available plan in your tenant");
    if (cable.status === "archived")
      throw new Error("Archived cables cannot change plans");
    validateActivationDate(args.effectiveMonth + "-01");
    if (args.effectiveMonth < cable.activationDate.slice(0, 7))
      throw new Error("Plan change precedes activation");
    const assignments = cable.planAssignments ?? [];
    if (
      assignments.some((entry) => entry.effectiveMonth === args.effectiveMonth)
    )
      throw new Error("A plan change already exists for that month");
    if (assignments.length >= 120)
      throw new Error("Plan history exceeds safe limit");
    await ctx.db.patch(cable._id, {
      planAssignments: [
        ...assignments,
        { effectiveMonth: args.effectiveMonth, planId: plan._id },
      ].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth)),
    });
    await audit(ctx, {
      tenantId,
      actorId: user._id,
      type: "internet.plan_changed",
      entity: "internetCables",
      entityId: cable._id,
      clientId: cable.clientId,
      summary: `Internet cable ${cable.code}: ${plan.name} effective ${args.effectiveMonth}`,
    });
  },
});

export const counts = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canViewNetwork(user);
    if (!tenantId) throw new Error("Select a tenant");
    const rows = await ctx.db
      .query("internetCables")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId))
      .take(5001);
    return { total: rows.length > 5000 ? null : rows.length };
  },
});
