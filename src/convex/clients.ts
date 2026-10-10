import { v } from "convex/values";
import {
  query,
  mutation,
  internalMutation,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireStaff,
  requireUser,
  canManageClients,
} from "./roles";
import { ROLES } from "./schema";
import { normalizePhone } from "./auth/phonePassword";
import { audit } from "./events";

const clientStatus = v.union(
  v.literal("active"),
  v.literal("suspended"),
  v.literal("archived"),
);

export const list = query({
  args: {
    search: v.optional(v.string()),
    status: v.optional(clientStatus),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);

    // Customers only ever see their own linked account.
    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      return own ? [own] : [];
    }

    if (!tenantId) return [];
    let clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    if (args.status) clients = clients.filter((c) => c.status === args.status);
    const search = args.search?.trim().toLowerCase();
    if (search) {
      clients = clients.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          c.code.toLowerCase().includes(search) ||
          c.address.toLowerCase().includes(search),
      );
    }
    return withNetworkMeta(ctx, tenantId, clients);
  },
});

/**
 * Clients joined with their network position (cabinet ids/codes + zone).
 * Same shape as `list` — intended for pickers that filter by cabinet or
 * zone (e.g. the WhatsApp audience picker).
 */
export const withMeta = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) return [];
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    return withNetworkMeta(ctx, tenantId, clients);
  },
});

/**
 * Join TV cables → cabinets → zones onto client rows so the UI can
 * filter/display by cabinet and distribution zone without client-side
 * joins or extra queries.
 */
async function withNetworkMeta<
  TClient extends { _id: string },
>(ctx: QueryCtx, tenantId: Id<"tenants">, clients: TClient[]) {
  const [cables, cabinets] = await Promise.all([
    ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
    ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
  ]);
  const cabById = new Map(cabinets.map((cb) => [cb._id, cb]));
  const cablesByClient = new Map<string, typeof cables>();
  for (const cb of cables) {
    const list = cablesByClient.get(cb.clientId) ?? [];
    list.push(cb);
    cablesByClient.set(cb.clientId, list);
  }
  return clients.map((c) => {
    const cabs = (cablesByClient.get(c._id) ?? [])
      .map((cb) => cabById.get(cb.cabinetId))
      .filter((cb): cb is (typeof cabinets)[number] => !!cb);
    const zone = cabs.find((cb) => cb.zone)?.zone;
    return {
      ...c,
      cabinetIds: [...new Set(cabs.map((cb) => cb._id))],
      cabinetCodes: [...new Set(cabs.map((cb) => cb.code))].sort(),
      zone: zone ?? undefined,
    };
  });
}

/**
 * Client profile for the customer-portal home (mobile). Returns the linked
 * client's service types (TV cable and/or electricity switch) and a derived
 * connection status with the strictest-first cascade:
 *   1. tenant stationStatus offline/maintenance → down/maintenance
 *   2. any assigned cabinet offline/maintenance → down/maintenance
 *   3. every active service row suspended → down
 *   4. otherwise up
 * All data is tenant-scoped and the customer may only read their own account.
 */
export const myProfile = query({
  args: {},
  handler: async (ctx) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (!tenantId) return null;
    const client = await ctx.db
      .query("clients")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!client) return null;

    const [settings, cables, switches, cabinets] = await Promise.all([
      ctx.db
        .query("settings")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .first(),
      ctx.db.query("tvCables").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("switches").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
    ]);

    const hasCable = cables.some((c) => c.status !== "archived");
    const hasElectricity = switches.some((s) => s.status !== "archived");

    const cabById = new Map(cabinets.map((c) => [c._id, c]));
    const station = settings?.stationStatus ?? "operational";

    // Tenant-level outage dominates, then any cabinet the client's services
    // hang from, then the per-service (switch/cable) suspended state.
    let status: "up" | "down" | "maintenance" = "up";
    if (station === "offline") status = "down";
    else if (station === "maintenance") status = "maintenance";
    if (status === "up") {
      const relevantCabs = [
        ...cables.map((c) => cabById.get(c.cabinetId)),
        ...switches.map((s) => cabById.get(s.cabinetId)),
      ].filter((c): c is NonNullable<typeof c> => !!c);
      if (relevantCabs.some((c) => c.status === "offline")) status = "down";
      else if (relevantCabs.some((c) => c.status === "maintenance")) status = "maintenance";
    }
    if (status === "up") {
      const anyActive = hasCable || hasElectricity;
      const allSuspended =
        anyActive &&
        (!hasCable || cables.every((c) => c.status === "suspended")) &&
        (!hasElectricity || switches.every((s) => s.status === "suspended"));
      if (allSuspended) status = "down";
    }

    // Per-service status follows the same cascade scoped to that service:
    // tenant outage → that service's cabinet → that service's own rows.
    const serviceStatus = (
      rows: (typeof cables)[number][] | (typeof switches)[number][],
    ): "up" | "down" | "maintenance" => {
      const active = rows.filter((r) => r.status !== "archived");
      if (active.length === 0) return "down"; // service not present
      if (station === "offline") return "down";
      if (station === "maintenance") return "maintenance";
      const cabs = active
        .map((r) => cabById.get(r.cabinetId))
        .filter((c): c is NonNullable<typeof c> => !!c);
      if (cabs.some((c) => c.status === "offline")) return "down";
      if (cabs.some((c) => c.status === "maintenance")) return "maintenance";
      if (active.every((r) => r.status === "suspended")) return "down";
      return "up";
    };

    return {
      client: {
        _id: client._id,
        code: client.code,
        name: client.name,
        family: client.family,
        address: client.address,
        status: client.status,
      },
      services: { cable: hasCable, electricity: hasElectricity },
      serviceStatus: {
        cable: serviceStatus(cables),
        electricity: serviceStatus(switches),
      },
      networkStatus: status,
    };
  },
});

export const get = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.id);
    if (!client) return null;
    if (user.role === ROLES.CUSTOMER) {
      return client.userId === user._id ? client : null;
    }
    if (client.tenantId !== user.tenantId && user.role !== ROLES.PLATFORM_ADMIN) {
      return null;
    }
    return client;
  },
});

/**
 * Client detail: the client plus every related object — TV cables, switches,
 * readings (with switch codes), bills (newest first), payments, and the
 * linked portal user (if any).
 */
export const detail = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.id);
    if (!client) return null;
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id) return null;
    } else if (client.tenantId !== tenantId) {
      return null;
    }

    const [cables, switches, readings, bills, payments] = await Promise.all([
      ctx.db.query("tvCables").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("switches").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("readings").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("bills").withIndex("by_client_period", (q) => q.eq("clientId", client._id)).collect(),
      ctx.db.query("payments").withIndex("by_client", (q) => q.eq("clientId", client._id)).collect(),
    ]);

    // Direct read — the previous global users-table scan (by phone index,
    // ALL tenants) only ever needed this one row and could hit the read cap.
    const linkedUser = client.userId ? await ctx.db.get(client.userId) : null;

    const switchCode = (id: string) => switches.find((s) => s._id === id)?.code ?? "—";

    return {
      client,
      linkedUser: linkedUser
        ? { _id: linkedUser._id, name: linkedUser.name, phone: linkedUser.phone }
        : null,
      cables: cables.sort((a, b) => a.code.localeCompare(b.code)),
      switches: switches.sort((a, b) => a.code.localeCompare(b.code)),
      readings: readings
        .sort((a, b) => b.year - a.year || b.month - a.month)
        .slice(0, 60)
        .map((r) => ({
          _id: r._id,
          year: r.year,
          month: r.month,
          switchCode: switchCode(r.switchId),
          prevValue: r.prevValue,
          currValue: r.currValue,
          kwh: r.kwh,
          via: r.via ?? "manual",
        })),
      bills: bills.sort((a, b) => b.year - a.year || b.month - a.month),
      payments: payments.sort((a, b) => b.createdAt - a.createdAt),
      counts: {
        cables: cables.length,
        switches: switches.length,
        readings: readings.length,
        bills: bills.length,
        payments: payments.length,
        openBalance: bills
          .filter((b) => b.status === "open")
          .reduce((sum, b) => sum + b.total, 0),
      },
    };
  },
});

export const nextCode = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return "CL-000001";
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    return `CL-${String(clients.length + 1).padStart(6, "0")}`;
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    family: v.optional(v.string()),
    address: v.string(),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
    phone: v.optional(v.string()),
    waived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const code = `CL-${String(clients.length + 1).padStart(6, "0")}`;

    const id = await ctx.db.insert("clients", {
      tenantId,
      name: args.name.trim(),
      family: args.family?.trim(),
      address: args.address.trim(),
      building: args.building?.trim(),
      street: args.street?.trim(),
      phone: args.phone ? normalizePhone(args.phone) : undefined,
      code,
      status: "active",
      waived: args.waived ?? false,
      balanceDue: 0,
      createdAt: Date.now(),
    });
    await audit(ctx, {
      tenantId,
      type: "client.created",
      entity: "clients",
      entityId: id,
      actorId: user._id,
      clientId: id,
      summary: `Client ${code} (${args.name.trim()} ${args.family ?? ""}`.trim() + ") added",
    });
    return id;
  },
});

export const update = mutation({
  args: {
    id: v.id("clients"),
    name: v.optional(v.string()),
    family: v.optional(v.string()),
    address: v.optional(v.string()),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
    phone: v.optional(v.string()),
    status: v.optional(clientStatus),
    waived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);

    const patch: Partial<typeof client> = {};
    for (const field of ["name", "family", "address", "building", "street"] as const) {
      if (args[field] !== undefined) patch[field] = args[field]!.trim();
    }
    if (args.phone !== undefined) patch.phone = args.phone ? normalizePhone(args.phone) : undefined;
    if (args.status !== undefined) patch.status = args.status;
    if (args.waived !== undefined) patch.waived = args.waived;
    await ctx.db.patch(args.id, patch);

    const changes: string[] = [];
    if (args.status !== undefined && args.status !== client.status)
      changes.push(`status ${client.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (client.waived ?? false))
      changes.push(args.waived ? "payments waived" : "waiver removed");
    if (args.name !== undefined && args.name.trim() !== client.name)
      changes.push(`renamed "${client.name}" → "${args.name.trim()}"`);
    if (args.phone !== undefined)
      changes.push("contact info updated");
    if (args.address !== undefined || args.building !== undefined || args.street !== undefined)
      changes.push("address updated");
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: client.tenantId,
        type: args.status !== undefined && args.status !== client.status
          ? "client.status_changed"
          : "client.updated",
        entity: "clients",
        entityId: args.id,
        actorId: user._id,
        clientId: args.id,
        summary: `Client ${client.code}: ${changes.join(", ")}`,
      });
    }
  },
});

export const remove = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete clients");
    }
    const client = await ctx.db.get(args.id);
    if (!client) return;
    await requireStaff(ctx, client.tenantId);

    // Soft-archive policy: keep billing history intact.
    await ctx.db.patch(args.id, { status: "archived" });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.removed",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: `Client ${client.code} archived (soft delete)`,
    });
  },
});

/** Internal: create a client without permission checks (demo seeding). */
export const createInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    name: v.string(),
    family: v.optional(v.string()),
    address: v.string(),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .collect();
    return await ctx.db.insert("clients", {
      tenantId: args.tenantId,
      name: args.name,
      family: args.family,
      address: args.address,
      building: args.building,
      street: args.street,
      code: `CL-${String(clients.length + 1).padStart(6, "0")}`,
      status: "active",
      balanceDue: 0,
      createdAt: Date.now(),
    });
  },
});

/** Internal: link a portal user to a client (demo seeding). */
export const linkUserInternal = internalMutation({
  args: { clientId: v.id("clients"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const client = await ctx.db.get(args.clientId);
    if (!client) throw new Error("Client not found");
    await ctx.db.patch(args.userId, {
      role: ROLES.CUSTOMER,
      tenantId: client.tenantId,
    });
    await ctx.db.patch(args.clientId, { userId: args.userId });
  },
});
/**
 * Fast client lookup for field search (mobile): matches name, family,
 * phone, or code against a prefix of the query. Returns a small page
 * (max 8 rows) — designed for type-as-you-search UIs, not bulk export.
 * Staff roles only (collectors use it to find a client before recording
 * a payment; admins to inspect bills/balance).
 */
export const quickSearch = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    const needle = args.q.trim().toLowerCase();
    if (needle.length < 2) return [];

    const rows = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const matches = rows
      .filter((c) => {
        const hay = [
          c.name,
          c.family ?? "",
          `${c.name} ${c.family ?? ""}`.trim(),
          c.phone ?? "",
          c.code,
        ]
          .join(" ")
          .toLowerCase();
        return needle.split(/\s+/).every((part) => hay.includes(part));
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
    return matches.map((c) => ({
      _id: c._id,
      code: c.code,
      name: c.name,
      family: c.family,
      phone: c.phone,
      address: c.address,
      balanceDue: c.balanceDue,
      status: c.status,
    }));
  },
});

/** Link a customer-portal user (by phone) to this client account (office/admin). */
export const linkUser = mutation({
  args: { id: v.id("clients"), phone: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);

    const phone = normalizePhone(args.phone);
    const target = await ctx.db
      .query("users")
      .withIndex("phone", (q) => q.eq("phone", phone))
      .unique();
    if (!target) {
      throw new Error(`No user found with phone ${phone} — create them on the Users page first`);
    }
    // SECURITY: the target must already belong to the caller's tenant.
    // Without this check, a phone from ANOTHER tenant (or the platform
    // admin's phone) would be silently reassigned to the caller's tenant and
    // demoted to customer — a cross-tenant account take-over.
    if (target.tenantId !== client.tenantId) {
      throw new Error("That user belongs to another workspace — accounts cannot be moved between tenants");
    }
    if (target.role === ROLES.TENANT_ADMIN || target.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("Admin accounts cannot be linked as portal customers");
    }

    await ctx.db.patch(target._id, {
      role: ROLES.CUSTOMER,
      tenantId: client.tenantId,
    });
    await ctx.db.patch(args.id, { userId: target._id });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.portal_linked",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: `Portal account linked (${phone})`,
    });
  },
});

/** Remove the portal-user link from a client (the user account is kept). */
export const unlinkUser = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);
    if (!client.userId) throw new Error("This client has no linked portal user");
    await ctx.db.patch(args.id, { userId: undefined });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.portal_unlinked",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: `Portal account unlinked`,
    });
  },
});
